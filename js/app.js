/**
 * Destrade Pro — Core Application (v4)
 * TradeFinder-grade analytics dashboard
 */

let watchlist = JSON.parse(localStorage.getItem('destrade_watchlist') || '["NIFTY 50","RELIANCE","TCS","HDFCBANK","INFY"]');

const App = {
    state: {
        indices: [],
        movers: { gainers: [], losers: [] },
        marketStatus: {},
        activeMoverTab: 'gainers',
        activeSymbol: null,
        activeTimeframe: '1m',
        chart: null,
        chartSeries: {},
        lastCandle: null,
        activeView: 'dashboard',
        screenerTab: 'longBuildup',
        discoveryMode: 'screener', // 'screener' or 'analysis'
        screenerSort: { key: 'pChange', dir: 'desc' },
        analysisSort: { key: 'oiChange', dir: 'desc' },
        analysisSearch: '',
        analysisBuildup: 'ALL',
        watchlistPrices: {},
        pcrHistory: {},
        biasTimeframe: (typeof localStorage !== 'undefined' && localStorage.getItem('destrade_bias_tf')) || '1h',
        scannerCache: { sell: [], buy: [], status: 'idle', completed: false },
        scannerExpiryMode: 'current',
        marginModel: 'zerodha_live',
        scannerCapitalMin: parseFloat(localStorage.getItem('destrade_scanner_capital_min')) || null,
        scannerCapitalMax: parseFloat(localStorage.getItem('destrade_scanner_capital_max')) || null,
        scannerSortBy: (typeof localStorage !== 'undefined' && localStorage.getItem('destrade_scanner_sort_by')) || 'premium',
        scannerOtmMin: parseFloat(localStorage.getItem('destrade_scanner_otm_min')) || 4,
        scannerOtmMax: parseFloat(localStorage.getItem('destrade_scanner_otm_max')) || 10,
        arbitrageCache: { candidates: [], status: 'idle', completed: false, lastScanTime: null },
        arbitrageType: 'CE',
        arbitrageSort: 'cashGap',
        arbitrageMinGap: 2500,
        arbitrageUniverse: 'top50',
        arbitrageExpiry: 'current',
        sectorMapping: {
            'BANK': ['HDFCBANK', 'ICICIBANK', 'SBIN', 'KOTAKBANK', 'AXISBANK', 'INDUSINDBK', 'BAJFINANCE'],
            'IT': ['TCS', 'INFY', 'HCLTECH', 'WIPRO', 'LTIM', 'TECHM'],
            'AUTO': ['MARUTI', 'TATAMOTORS', 'M&M', 'BAJAJ-AUTO', 'EICHERMOT', 'HEROMOTOCO'],
            'PHARMA': ['SUNPHARMA', 'CIPLA', 'DRREDDY', 'DIVISLAB', 'APOLLOHOSP', 'AUROPHARMA', 'LUPIN', 'GLENMARK'],
            'METAL': ['TATASTEEL', 'HINDALCO', 'JSWSTEEL', 'COALINDIA', 'NMDC', 'SAIL', 'NATIONALUM', 'VEDL'],
            'FMCG': ['HINDUNILVR', 'ITC', 'NESTLEIND', 'BRITANNIA', 'MARICO', 'VBL', 'COLPAL', 'GODREJCP'],
            'REALTY': ['DLF', 'GODREJPROP', 'OBEROIRLTY', 'PHENIXLTD', 'PRESTIGE'],
            'ENERGY': ['RELIANCE', 'ONGC', 'NTPC', 'POWERGRID', 'BPCL', 'IOC', 'GAIL', 'TATAPOWER', 'ADANIGREEN'],
            'MEDIA': ['ZEEL', 'PVRINOX', 'SUNTV', 'PVR'],
            'FINANCE': ['HDFCBANK', 'ICICIBANK', 'SBIN', 'KOTAKBANK', 'AXISBANK', 'BAJFINANCE', 'PFC', 'RECLTD', 'CHOLAFIN', 'MUTHOOTFIN'],
        },
        activeSector: null,
    },

    init() {
        console.log('🚀 Destrade Pro Initializing...');
        try { this.setupFirebaseSync(); } catch (e) { console.warn(e); }
        try { this.initFirebaseTimeEngine('NIFTY'); } catch (e) { console.warn(e); }
        try { this.initCapacitorPushNotifications(); } catch (e) { console.warn(e); }
        try { this.setupViews(); } catch (e) { console.warn(e); }
        try { this.setupListeners(); } catch (e) { console.warn(e); }
        try { this.startClock(); } catch (e) { console.warn(e); }
        try { this.render(); } catch (e) { console.warn(e); }
        try { this.startDataPolling(); } catch (e) { console.warn(e); }
        try { this.startIntradayHearts(); } catch (e) { console.warn(e); }
        try { this.setupVisibilityAPI(); } catch (e) { console.warn(e); }
        try { this.setupPcrSearchClickOutside(); } catch (e) { console.warn(e); }
        try { this.setupPcrCanvasResizeListener(); } catch (e) { console.warn(e); }
        try { this.updatePhoneAlertsButtonUI(); } catch (e) { console.warn(e); }
        // Auto-initialize Android notification channels & permissions
        try { this.autoInitNotificationPermissions(); } catch (e) { console.warn(e); }
    },

    setupVisibilityAPI() {
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) {
                console.log('▶️ App active — instant Market Bias refresh');
                this.fetchPcrSnapshotImmediate();
            } else {
                console.log('⏸️ App backgrounded — snapshot polling sleeping to save bandwidth');
            }
        });
    },

    setupPcrCanvasResizeListener() {
        window.addEventListener('resize', () => {
            if (this.state.activeView === 'pcr-analytics' && this.state.pcrAnalyticsSymbol) {
                if (this._pcrResizeTimer) clearTimeout(this._pcrResizeTimer);
                this._pcrResizeTimer = setTimeout(() => {
                    this.renderPcrAnalyticsChartCanvas(this.state.pcrAnalyticsSymbol);
                }, 150);
            }
        });
    },

    setupPcrSearchClickOutside() {
        document.addEventListener('click', (e) => {
            const wrapper = document.getElementById('pcr-search-wrapper');
            const popup = document.getElementById('pcr-symbol-suggestions');
            if (wrapper && popup && !wrapper.contains(e.target)) {
                popup.style.display = 'none';
            }
        });
    },

    setupVisibilityAPI() {
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                console.log('💤 Tab hidden, pausing polling...');
                this._stopPolling = true;
            } else {
                console.log('✨ Tab visible, resuming polling...');
                this._stopPolling = false;
                this.fetchData(); // Immediate fetch on resume
            }
        });
    },

    setupFirebaseSync() {
        try {
            if (window.db && typeof db.ref === 'function') {
                console.log('🔥 Setting up Firebase Sync...');
                db.ref('watchlist').on('value', snap => {
                    if (snap.exists()) {
                        watchlist = snap.val();
                        this.renderWatchlist();
                    }
                }, () => { });
                db.ref('sectors').on('value', snap => {
                    if (snap.exists()) {
                        this.state.sectorMapping = snap.val();
                        if (this.state.activeView === 'sectors' || this.state.activeView === 'dashboard') this.render();
                    }
                }, () => { });
                // 24/7 Cloud Background Alert Listener
                db.ref('latest_alert').on('value', snap => {
                    if (snap.exists()) {
                        const alert = snap.val();
                        if (alert && alert.timestamp && (Date.now() - alert.timestamp < 300000)) {
                            this.handleServerAlert(alert);
                        }
                    }
                }, () => { });
                // Realtime Instant Push for PCR Snapshot across both partitioned databases (DB1: A-I + Indices, DB2: J-Z)
                this._liveSnapshotDb1 = {};
                this._liveSnapshotDb2 = {};

                const updateMergedLiveSnapshot = () => {
                    this._liveSnapshot = Object.assign({}, this._liveSnapshotDb1, this._liveSnapshotDb2);
                    this._snapshotLastUpdated = Date.now();
                    this.renderPcrIntradayScreener();
                    this.renderMarketPulse();
                    this.renderSectorQuickLook();
                };

                const dbPrimary = window.db1 || db;
                if (dbPrimary && typeof dbPrimary.ref === 'function') {
                    dbPrimary.ref('pcr_snapshot').on('value', snap => {
                        if (snap.exists()) {
                            const val = snap.val();
                            if (val && typeof val === 'object') {
                                this._liveSnapshotDb1 = val;
                                updateMergedLiveSnapshot();
                                console.log(`🔥 DB1 Snapshot Push (${Object.keys(val).length} symbols)`);
                            }
                        }
                    }, () => { });
                }

                const dbSecondary = window.db2;
                if (dbSecondary && typeof dbSecondary.ref === 'function') {
                    dbSecondary.ref('pcr_snapshot').on('value', snap => {
                        if (snap.exists()) {
                            const val = snap.val();
                            if (val && typeof val === 'object') {
                                this._liveSnapshotDb2 = val;
                                updateMergedLiveSnapshot();
                                console.log(`🔥 DB2 Snapshot Push (${Object.keys(val).length} symbols)`);
                            }
                        }
                    }, () => { });
                }
            }
            // Auto-prefill full PCR history for Screener on startup
            this.prefillAllPcrHistoryForScreener();
        } catch (e) {
            console.warn('Firebase Sync Warning:', e.message);
        }
    },

    showToast(message, duration = 3500) {
        try {
            let container = document.getElementById('destrade-toast-container');
            if (!container) {
                container = document.createElement('div');
                container.id = 'destrade-toast-container';
                container.style.cssText = 'position: fixed; bottom: 85px; right: 16px; left: 16px; z-index: 99999; display: flex; flex-direction: column; gap: 8px; pointer-events: none; max-width: 420px; margin: 0 auto;';
                document.body.appendChild(container);
            }

            const toast = document.createElement('div');
            toast.style.cssText = 'background: rgba(15, 23, 42, 0.95); border: 1px solid rgba(56, 189, 248, 0.4); color: #f8fafc; padding: 0.65rem 1rem; border-radius: 8px; font-size: 0.82rem; font-weight: 700; box-shadow: 0 10px 25px rgba(0,0,0,0.5); backdrop-filter: blur(10px); pointer-events: auto; display: flex; align-items: center; justify-content: space-between; transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);';
            toast.innerHTML = `<span>${message}</span><i class="fas fa-times" onclick="this.parentElement.remove()" style="cursor:pointer; opacity:0.6; margin-left:0.5rem; padding:0.2rem;"></i>`;

            container.appendChild(toast);

            setTimeout(() => {
                if (toast && toast.parentElement) {
                    toast.style.opacity = '0';
                    toast.style.transform = 'translateY(10px)';
                    setTimeout(() => { if (toast.parentElement) toast.remove(); }, 300);
                }
            }, duration);
        } catch (e) {
            console.log('Toast:', message);
        }
    },

    handleServerAlert(alert) {
        if (!this.phoneAlertsEnabled || !alert || !alert.id) return;
        if (!this._seenServerAlerts) this._seenServerAlerts = new Set();
        if (this._seenServerAlerts.has(alert.id)) return;
        this._seenServerAlerts.add(alert.id);

        this.sendPhoneNotification(alert.title, alert.body);
        this.showToast(`🔔 ${alert.title}`);
    },

    async prefillAllPcrHistoryForScreener() {
        // Step 1: Instantly fetch 30KB snapshot f        await this.fetchPcrSnapshotImmediate();

        // Step 2: Start fast 30s auto-refresh loop
        this.startPcrHistoryAutoRefresh();

        // Step 3: Lightweight background screener init without heavy 3.2MB full DB download
        setTimeout(() => {
            this.renderPcrIntradayScreener();
        }, 300);
    },

    // Universal Snapshot Normalizer: seamless support for both Ultra-Compact Array & Legacy Object formats
    normalizeSnapshotItem(s) {
        if (!s) return null;
        if (Array.isArray(s)) {
            const curTime = s[0] || 0;
            const curVal = s[1] || 0;
            const curSpot = s[2] || 0;
            const curTimeStr = s[3] || '';
            const m5Val = s[4] || 0;
            const m15Val = s[5] || 0;
            const m30Val = s[6] || 0;
            const h1Val = s[7] || 0;
            const m5Time = s[8] || 0;
            const m15Time = s[9] || 0;
            const m30Time = s[10] || 0;
            const h1Time = s[11] || 0;
            const m5Spot = s[12] || 0;
            const m15Spot = s[13] || 0;
            const m30Spot = s[14] || 0;
            const h1Spot = s[15] || 0;

            return {
                curTime,
                curVal,
                curSpot,
                curTimeStr,
                m5: m5Val > 0 ? [m5Time || (curTime - 300), m5Val, m5Spot || curSpot] : null,
                m15: m15Val > 0 ? [m15Time || (curTime - 900), m15Val, m15Spot || curSpot] : null,
                m30: m30Val > 0 ? [m30Time || (curTime - 1800), m30Val, m30Spot || curSpot] : null,
                h: h1Val > 0 ? [h1Time || (curTime - 3600), h1Val, h1Spot || curSpot] : null,
                c: [curTime, curVal, curSpot, curTimeStr],
                cur: { time: curTime, value: curVal, spot: curSpot, timeStr: curTimeStr },
                h1: { time: h1Time, value: h1Val, spot: h1Spot }
            };
        }

        // Legacy object format fallback
        const curVal = s.c ? s.c[1] : (s.cur ? s.cur.value : 0);
        const curSpot = s.c ? s.c[2] : (s.cur ? s.cur.spot : 0);
        const curTime = s.c ? s.c[0] : (s.cur ? s.cur.time : 0);
        const curTimeStr = s.c ? s.c[3] : (s.cur ? s.cur.timeStr : '');
        const h1Val = s.h ? s.h[1] : (s.h1 ? s.h1.value : 0);
        const h1Spot = s.h ? s.h[2] : (s.h1 ? s.h1.spot : 0);
        const h1Time = s.h ? s.h[0] : (s.h1 ? s.h1.time : 0);

        return {
            curTime,
            curVal,
            curSpot,
            curTimeStr,
            m5: s.m5 || null,
            m15: s.m15 || null,
            m30: s.m30 || null,
            h: s.h || (h1Val > 0 ? [h1Time, h1Val, h1Spot] : null),
            c: s.c || [curTime, curVal, curSpot, curTimeStr],
            cur: s.cur || { time: curTime, value: curVal, spot: curSpot, timeStr: curTimeStr },
            h1: s.h1 || { time: h1Time, value: h1Val, spot: h1Spot }
        };
    },

    async fetchPcrSnapshotImmediate() {
        try {
            const now = Date.now();
            const url1 = `${window.FIREBASE_URL_1 || 'https://destrade-default-rtdb.firebaseio.com'}/pcr_snapshot.json?t=${now}`;
            const url2 = `${window.FIREBASE_URL_2 || 'https://destrade-2-default-rtdb.firebaseio.com'}/pcr_snapshot.json?t=${now}`;

            const [res1, res2] = await Promise.all([
                fetch(url1, { cache: 'no-store' }).catch(() => null),
                fetch(url2, { cache: 'no-store' }).catch(() => null)
            ]);

            let snap1 = null;
            let snap2 = null;

            if (res1 && res1.ok) {
                try { snap1 = await res1.json(); } catch (e) { }
            }
            if (res2 && res2.ok) {
                try { snap2 = await res2.json(); } catch (e) { }
            }

            if (snap1 && typeof snap1 === 'object') this._liveSnapshotDb1 = snap1;
            if (snap2 && typeof snap2 === 'object') this._liveSnapshotDb2 = snap2;

            const mergedSnapshot = Object.assign({}, this._liveSnapshotDb1 || {}, this._liveSnapshotDb2 || {});
            const totalKeys = Object.keys(mergedSnapshot).length;
            if (totalKeys > 0) {
                this._liveSnapshot = mergedSnapshot;
                this._snapshotLastUpdated = Date.now();
                console.log(`⚡ Multi-DB Snapshot Refreshed (${totalKeys} symbols [DB1: ${Object.keys(this._liveSnapshotDb1 || {}).length}, DB2: ${Object.keys(this._liveSnapshotDb2 || {}).length}])`);
                this.renderPcrIntradayScreener();
                this.renderMarketPulse();
                this.renderSectorQuickLook();
            }
        } catch (e) {
            console.warn('Instant snapshot fetch notice:', e);
        }
    },

    startPcrHistoryAutoRefresh() {
        if (this._pcrAutoRefreshStarted) return;
        this._pcrAutoRefreshStarted = true;

        // Continuous 30s snapshot polling for near-real-time Market Bias & Market Pulse
        const SNAPSHOT_INTERVAL = 30 * 1000;
        // Slower single-symbol chart history refresh every 2 minutes (when viewing PCR Analytics)
        const SINGLE_CHART_REFRESH_INTERVAL = 2 * 60 * 1000;

        // --- CONTINUOUS SNAPSHOT LOOP (30s) ---
        const snapshotLoop = async () => {
            await this.fetchPcrSnapshotImmediate();
            setTimeout(snapshotLoop, SNAPSHOT_INTERVAL);
        };

        // --- ON-DEMAND SINGLE CHART REFRESH LOOP (2 min - ONLY active chart, 17KB) ---
        const chartRefreshLoop = async () => {
            if (!document.hidden && this.state.activeView === 'pcr-analytics' && this.state.pcrAnalyticsSymbol) {
                try {
                    await this.prefillIntradayPcrHistory(this.state.pcrAnalyticsSymbol);
                } catch (e) { }
            }
            setTimeout(chartRefreshLoop, SINGLE_CHART_REFRESH_INTERVAL);
        };

        // Start snapshot loop immediately (first tick in 5 seconds)
        setTimeout(snapshotLoop, 5 * 1000);
        // Start chart history loop after 2 minutes
        setTimeout(chartRefreshLoop, SINGLE_CHART_REFRESH_INTERVAL);
    },

    // Fast Multi-Timeframe Bias computation — 100% Pure PCR Delta, ranked strictly by PCR move magnitude
    computeMarketBiasFromSnapshot(targetTf) {
        const snapshot = this._liveSnapshot;
        if (!snapshot || typeof snapshot !== 'object') return { tfLabel: '1-Hour', bull: [], bear: [], topBull: [], topBear: [] };

        const tf = targetTf || (this.state && this.state.biasTimeframe) || '1h';
        const tfMap = {
            '5m': { pcrIdx: 4, spotIdx: 12, timeIdx: 8, label: '5-Min' },
            '15m': { pcrIdx: 5, spotIdx: 13, timeIdx: 9, label: '15-Min' },
            '30m': { pcrIdx: 6, spotIdx: 14, timeIdx: 10, label: '30-Min' },
            '1h': { pcrIdx: 7, spotIdx: 15, timeIdx: 11, label: '1-Hour' }
        };
        const config = tfMap[tf] || tfMap['1h'];

        const bullList = [];
        const bearList = [];

        Object.keys(snapshot).forEach(sym => {
            const raw = snapshot[sym];
            if (!raw) return;

            let curPcr, curSpot, curTimeStr, refPcr, refSpot;

            if (Array.isArray(raw)) {
                // Ultra-Compact Array format: [curTime, curPcr, curSpot, timeStr, m5Pcr, m15Pcr, m30Pcr, h1Pcr, ...]
                curPcr = raw[1] || 0;
                curSpot = raw[2] || 0;
                curTimeStr = raw[3] || '';
                refPcr = raw[config.pcrIdx] || 0;
                refSpot = raw[config.spotIdx] || 0;
            } else {
                // Legacy object format fallback
                const norm = this.normalizeSnapshotItem(raw);
                if (!norm) return;
                curPcr = norm.curVal;
                curSpot = norm.curSpot;
                curTimeStr = norm.curTimeStr || '';
                const tfKey = tf === '5m' ? 'm5' : tf === '15m' ? 'm15' : tf === '30m' ? 'm30' : 'h';
                const ref = norm[tfKey];
                refPcr = (ref && ref[1]) ? ref[1] : 0;
                refSpot = (ref && ref[2]) ? ref[2] : 0;
            }

            // Must have valid current PCR and reference PCR
            if (!curPcr || curPcr <= 0 || !refPcr || refPcr <= 0) return;

            // Pure PCR Delta — this is the ONLY factor that determines ranking
            const pcrDiff = curPcr - refPcr;
            const pcrPct = (pcrDiff / refPcr) * 100;

            // Spot data for display only (never affects ranking or filtering)
            const spotDiff = (curSpot && refSpot) ? (curSpot - refSpot) : 0;
            const spotPct = refSpot > 0 ? ((spotDiff / refSpot) * 100) : 0;

            // Skip zero or negligible PCR changes
            if (Math.abs(pcrDiff) < 0.0001) return;

            const item = {
                symbol: sym,
                pcrCur: curPcr,
                pcr1h: refPcr,
                pcr1hDiff: pcrDiff,
                pcr1hPct: pcrPct,
                spotCur: curSpot,
                spot1hDiff: spotDiff,
                spot1hPct: spotPct,
                timeStr: curTimeStr,
                tfLabel: config.label
            };

            // Classify by PCR direction only: > 0 = Bullish, < 0 = Bearish
            if (pcrDiff > 0) bullList.push(item);
            else bearList.push(item);
        });

        // Rank strictly by PCR delta magnitude: highest PCR expansion first for Bullish, biggest PCR collapse first for Bearish
        bullList.sort((a, b) => (b.pcr1hDiff - a.pcr1hDiff) || (b.pcr1hPct - a.pcr1hPct));
        bearList.sort((a, b) => (a.pcr1hDiff - b.pcr1hDiff) || (a.pcr1hPct - b.pcr1hPct));

        return {
            tfLabel: config.label,
            bull: bullList,
            bear: bearList,
            topBull: bullList.slice(0, 5),
            topBear: bearList.slice(0, 5)
        };
    },

    compute1HourMarketBiasFromSnapshot() {
        return this.computeMarketBiasFromSnapshot((this.state && this.state.biasTimeframe) || '1h');
    },

    computeDualActionFromSnapshot(targetTf) {
        const snapshot = this._liveSnapshot;
        if (!snapshot || typeof snapshot !== 'object') return { bull: [], bear: [], topBull: [], topBear: [], tfLabel: '15-Min' };

        // Default to 15m for genuine surge momentum unless specified
        const tf = targetTf || (this.state && this.state.biasTimeframe) || '15m';
        const tfMap = {
            '5m':  { pcrIdx: 4, spotIdx: 12, label: '5-Min' },
            '15m': { pcrIdx: 5, spotIdx: 13, label: '15-Min' },
            '30m': { pcrIdx: 6, spotIdx: 14, label: '30-Min' },
            '1h':  { pcrIdx: 7, spotIdx: 15, label: '1-Hour' }
        };
        const config = tfMap[tf] || tfMap['15m'];

        const bullList = [];
        const bearList = [];

        Object.keys(snapshot).forEach(sym => {
            const raw = snapshot[sym];
            if (!raw) return;

            let curPcr, curSpot, curTimeStr;
            let refPcr, refSpot;
            let m5Pcr, m5Spot;

            if (Array.isArray(raw)) {
                curPcr = raw[1] || 0;
                curSpot = raw[2] || 0;
                curTimeStr = raw[3] || '';
                refPcr = raw[config.pcrIdx] || 0;
                refSpot = raw[config.spotIdx] || 0;
                m5Pcr = raw[4] || 0;
                m5Spot = raw[12] || 0;
            } else {
                const norm = this.normalizeSnapshotItem(raw);
                if (!norm) return;
                curPcr = norm.curVal;
                curSpot = norm.curSpot;
                curTimeStr = norm.curTimeStr || '';
                const tfKey = tf === '5m' ? 'm5' : tf === '15m' ? 'm15' : tf === '30m' ? 'm30' : 'h';
                const ref = norm[tfKey];
                refPcr = (ref && ref[1]) ? ref[1] : 0;
                refSpot = (ref && ref[2]) ? ref[2] : 0;
                m5Pcr = (norm.m5 && norm.m5[1]) ? norm.m5[1] : 0;
                m5Spot = (norm.m5 && norm.m5[2]) ? norm.m5[2] : 0;
            }

            if (curPcr <= 0 || refPcr <= 0) return;

            const pcrDiff = curPcr - refPcr;
            const pcrPct = refPcr > 0 ? ((pcrDiff / refPcr) * 100) : 0;
            const spotDiff = (curSpot && refSpot) ? (curSpot - refSpot) : 0;
            const spotPct = refSpot > 0 ? ((spotDiff / refSpot) * 100) : 0;

            const isBullishAligned = (spotDiff > 0 && pcrDiff > 0);
            const isBearishAligned = (spotDiff < 0 && pcrDiff < 0);

            if (!isBullishAligned && !isBearishAligned) return;

            const absSpotPct = Math.abs(spotPct);
            const absPcrPct = Math.abs(pcrPct);

            // Filter out micro noise: requires at least 0.15% spot move & genuine PCR shift (>= 0.8% or >= 0.003 absolute)
            if (absSpotPct < 0.15 || (absPcrPct < 0.8 && Math.abs(pcrDiff) < 0.003)) return;

            // Strict Freshness & Anti-Stale Guard: Evaluate latest 5-minute single tick
            let m5SpotPct = 0;
            let m5PcrPct = 0;
            let m5SpotDiff = 0;
            let m5PcrDiff = 0;

            if (m5Spot > 0 && m5Pcr > 0) {
                m5SpotDiff = curSpot - m5Spot;
                m5SpotPct = (m5SpotDiff / m5Spot) * 100;
                m5PcrDiff = curPcr - m5Pcr;
                m5PcrPct = (m5PcrDiff / m5Pcr) * 100;

                if (isBullishAligned) {
                    // Retreating on latest tick: dump from surge
                    if (m5SpotPct < -0.03 || m5PcrDiff < -0.003) return;
                    // Stalled: multi-tick window with zero active forward velocity
                    if (tf !== '5m' && m5SpotDiff <= 0 && m5PcrDiff <= 0) return;
                } else if (isBearishAligned) {
                    // Bouncing on latest tick: drop from crash
                    if (m5SpotPct > 0.03 || m5PcrDiff > 0.003) return;
                    // Stalled:
                    if (tf !== '5m' && m5SpotDiff >= 0 && m5PcrDiff >= 0) return;
                }
            }

            // Recalibrated Dynamic PowerScore: Logarithmic scaling across 50 to 95+ (no 99 saturation)
            const harmonicPct = Math.sqrt(absSpotPct * absPcrPct);
            const baseScore = 52 + (Math.log10(1 + harmonicPct) * 38);

            // Acceleration bonus for aggressive current-tick momentum
            let accelBonus = 0;
            if (m5Spot > 0 && m5Pcr > 0) {
                const m5DirSpot = isBullishAligned ? m5SpotPct : -m5SpotPct;
                const m5DirPcr = isBullishAligned ? m5PcrPct : -m5PcrPct;
                const m5Harmonic = Math.sqrt(Math.max(0, m5DirSpot) * Math.max(0, m5DirPcr));
                accelBonus = Math.min(6, m5Harmonic * 2.5);
            }

            let powerScore = Math.min(97, Math.max(50, Math.round(baseScore + accelBonus)));

            if (isBullishAligned) {
                bullList.push({
                    symbol: sym,
                    pcrCur: curPcr,
                    pcrDiff,
                    pcrPct,
                    spotCur: curSpot,
                    spotDiff,
                    spotPct,
                    powerScore,
                    tag: '🚀 PURE DUAL SURGE',
                    tagBg: 'rgba(16, 185, 129, 0.25)',
                    tagColor: '#10b981',
                    timeStr: curTimeStr
                });
            }

            if (isBearishAligned) {
                bearList.push({
                    symbol: sym,
                    pcrCur: curPcr,
                    pcrDiff,
                    pcrPct,
                    spotCur: curSpot,
                    spotDiff,
                    spotPct,
                    powerScore,
                    tag: '📉 PURE DUAL CRASH',
                    tagBg: 'rgba(239, 68, 68, 0.25)',
                    tagColor: '#ef4444',
                    timeStr: curTimeStr
                });
            }
        });

        bullList.sort((a, b) => b.powerScore - a.powerScore || b.pcrPct - a.pcrPct);
        bearList.sort((a, b) => b.powerScore - a.powerScore || a.pcrPct - b.pcrPct);

        return {
            bull: bullList,
            bear: bearList,
            topBull: bullList.slice(0, 5),
            topBear: bearList.slice(0, 5),
            tfLabel: config.label
        };
    },

    setupViews() {
        const views = ['dashboard', 'symbol-overview', 'option-chain', 'oi-clock', 'discovery', 'sectors', 'pcr-analytics'];
        views.forEach(v => {
            const el = document.getElementById(`view-${v}`);
            if (!el) {
                const div = document.createElement('div');
                div.id = `view-${v}`;
                div.className = 'view-container';
                document.querySelector('.main-content').appendChild(div);
            }
        });
    },

    switchView(viewId) {
        document.querySelectorAll('.view-container').forEach(v => v.classList.remove('active'));
        const target = document.getElementById(`view-${viewId}`);
        if (target) {
            target.classList.add('active');
            target.style.animation = 'none';
            target.offsetHeight;
            target.style.animation = '';
        }

        document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
        const navItem = document.querySelector(`.nav-item[data-view="${viewId}"]`);
        if (navItem) navItem.classList.add('active');

        this.state.activeView = viewId;

        // Stop option chain auto-refresh when leaving that view
        if (viewId !== 'option-chain') this._stopOCAutoRefresh();

        if (viewId === 'oi-clock') this.renderOIClock();
        if (viewId === 'discovery') this.renderDiscovery();
        if (viewId === 'sectors') this.renderSectors();
        if (viewId === 'pcr-analytics') this.renderPcrAnalyticsView();
        if (viewId === 'symbol-overview' && !this.state.activeSymbol) this.showSymbolOverview('NIFTY 50');
    },

    setupListeners() {
        document.querySelectorAll('.nav-item[data-view]').forEach(link => {
            link.addEventListener('click', e => {
                e.preventDefault();
                this.switchView(link.dataset.view);
                document.querySelector('.sidebar').classList.remove('mobile-active');
            });
        });

        const mobileToggle = document.getElementById('mobile-sidebar-toggle');
        if (mobileToggle) {
            mobileToggle.addEventListener('click', () => {
                document.querySelector('.sidebar').classList.toggle('mobile-active');
            });
        }

        document.querySelectorAll('.movers-tabs button').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.movers-tabs button').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                this.state.activeMoverTab = btn.innerText.toLowerCase();
                this.renderMovers();
            });
        });

        document.addEventListener('click', e => {
            const el = e.target.closest('[data-symbol]');
            if (el) { e.preventDefault(); this.showSymbolOverview(el.dataset.symbol); }
        });

        const input = document.getElementById('symbol-search');
        const results = document.getElementById('search-results');
        if (input && results) {
            let debounce;
            input.addEventListener('input', () => {
                clearTimeout(debounce);
                debounce = setTimeout(() => {
                    const q = input.value.trim();
                    if (q.length < 1) { results.style.display = 'none'; return; }
                    const matches = window.nseApi.searchSymbols(q);
                    if (matches.length) {
                        results.innerHTML = matches.map(s => `
                            <div class="search-item" data-symbol="${s}">
                                <span>${s}</span>
                                <span class="search-meta">F&O</span>
                            </div>
                        `).join('');
                        results.style.display = 'block';
                    } else {
                        results.style.display = 'none';
                    }
                }, 150);
            });
            document.addEventListener('click', e => { if (!input.contains(e.target) && !results.contains(e.target)) results.style.display = 'none'; });
        }

        document.addEventListener('keydown', e => {
            if (e.key === '/' && document.activeElement.tagName !== 'INPUT') {
                e.preventDefault();
                document.getElementById('symbol-search')?.focus();
            }
            if (e.key === 'Escape') {
                if (document.activeElement.tagName === 'INPUT') {
                    document.activeElement.blur();
                    return;
                }
                document.getElementById('search-results').style.display = 'none';
                if (this.state.activeView !== 'dashboard') this.switchView('dashboard');
                if (document.querySelector('.modal-overlay.active')) {
                    document.querySelectorAll('.modal-overlay').forEach(m => m.classList.remove('active'));
                }
            }
        });

        window.addEventListener('resize', () => {
            if (this._resizeTimeout) clearTimeout(this._resizeTimeout);
            this._resizeTimeout = setTimeout(() => {
                if (this.state.activeView === 'oi-clock' || this.state.activeView === 'option-chain' || this.state.activeView === 'symbol-overview') {
                    const sym = this.state.activeSymbol || 'NIFTY';
                    const cont = document.getElementById('pcr-chart-container');
                    if (cont && cont.style.display !== 'none') {
                        this.renderPcrChartCanvas(sym);
                    }
                }
            }, 150);
        });
    },

    startClock() {
        const update = () => {
            const now = this.getISTDate();
            const t = now.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false });
            const el = document.getElementById('clock-time');
            if (el) el.textContent = t;

            const lastUpEl = document.getElementById('last-update');
            if (lastUpEl) lastUpEl.textContent = t;

            const h = now.getHours();
            const m = now.getMinutes();
            const mins = h * 60 + m;
            const sessionEl = document.getElementById('clock-session');
            if (sessionEl) {
                if (mins >= 555 && mins < 570) { sessionEl.textContent = 'PRE-OPEN'; sessionEl.style.background = 'var(--amber-soft)'; sessionEl.style.color = 'var(--amber)'; }
                else if (mins >= 570 && mins < 930) { sessionEl.textContent = 'LIVE'; sessionEl.style.background = 'var(--up-soft)'; sessionEl.style.color = 'var(--up)'; }
                else if (mins >= 930 && mins < 960) { sessionEl.textContent = 'POST-MKT'; sessionEl.style.background = 'var(--amber-soft)'; sessionEl.style.color = 'var(--amber)'; }
                else { sessionEl.textContent = 'CLOSED'; sessionEl.style.background = 'var(--down-soft)'; sessionEl.style.color = 'var(--down)'; }
            }
        };
        update();
        setInterval(update, 1000);
    },

    isLiveMarketHours() {
        const now = this.getISTDate();
        const day = now.getDay();
        if (day === 0 || day === 6) return false; // Weekend
        const mins = now.getHours() * 60 + now.getMinutes();
        return mins >= 555 && mins < 930; // 09:15 AM to 03:30 PM IST
    },

    startLivePcrCloudRelay() {
        if (this._pcrRelayStarted) return;
        this._pcrRelayStarted = true;

        const runRelay = async () => {
            if (this.isLiveMarketHours()) {
                const mainSymbols = ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY'];
                if (this.state.activeSymbol) {
                    const cleanActive = this.state.activeSymbol.replace('NIFTY 50', 'NIFTY').replace('NIFTY BANK', 'BANKNIFTY').toUpperCase();
                    if (!mainSymbols.includes(cleanActive)) mainSymbols.push(cleanActive);
                }

                for (const sym of mainSymbols) {
                    try {
                        const topData = await window.nseApi.getTopPCR(sym);
                        if (topData && topData.pcr) {
                            this.recordPcr(sym, parseFloat(topData.pcr), parseFloat(topData.spot) || 0);
                        }
                    } catch (e) { }
                }
            }
        };

        runRelay();
        setInterval(runRelay, 60000); // 60-second live background sync for Firebase PCR history
    },

    async startDataPolling() {
        if (this._isPolling) return;
        this._isPolling = true;
        this.startLivePcrCloudRelay();

        const poll = async () => {
            if (!this._stopPolling) {
                await this.fetchData();
            }
            // Live market hours: 2s poll. Outside market hours: 60s background check
            const delay = this.isLiveMarketHours() ? 2000 : 60000;
            setTimeout(poll, delay);
        };
        poll();
    },

    async fetchData() {
        try {
            const alive = await window.nseApi.checkProxy();
            this.updateProxyBadge(alive);

            // Outside market hours: if closing snapshot loaded, freeze data to prevent post-market settlement fluctuations
            const isLive = this.isLiveMarketHours();
            if (!isLive && this._hasLoadedPostMarketData) {
                return;
            }

            // Batch 1: Essential Dashboard Info
            const [indices, screenerData, status] = await Promise.all([
                window.nseApi.getAllIndices().catch(() => []),
                window.nseApi.getScreenerData().catch(() => ({ all: [] })),
                window.nseApi.getMarketStatus().catch(() => ({ marketStatus: 'Closed' }))
            ]);

            this.state.indices = indices || [];
            if (screenerData && screenerData.all && screenerData.all.length > 0) {
                this.state.movers = {
                    gainers: [...(screenerData.all || [])].sort((a, b) => b.pChange - a.pChange).slice(0, 10),
                    losers: [...(screenerData.all || [])].sort((a, b) => a.pChange - b.pChange).slice(0, 10)
                };
                if (!isLive) {
                    this._hasLoadedPostMarketData = true; // Lock static closing values
                }
            }
            this.state.marketStatus = status;

            this.render();

            // Batch 2: View-Specific Deep Dives (Conditional)
            if (this.state.activeSymbol && this.state.activeView === 'symbol-overview') {
                this.updateLivePrice();
            }

            // Batch 3: Background tasks (Lower priority)
            if (this.state.activeView === 'dashboard') {
                this.updateWatchlistPrices();
            }

            const lastUpEl = document.getElementById('last-update');
            if (lastUpEl) lastUpEl.textContent = this.getISTDate().toLocaleTimeString('en-IN', { hour12: false });
        } catch (e) { console.error('Poll Error:', e); }
    },

    render() {
        this.renderStatus();
        this.renderTicker();
        this.renderMovers();
        this.renderMarketPulse();
        this.renderSectorQuickLook();
        this.renderWatchlist();
        this.renderPcrIntradayScreener();
    },

    renderStatus() {
        const dot = document.querySelector('.status-dot');
        const text = document.querySelector('.status-text');
        if (dot && text) {
            const s = this.state.marketStatus.marketStatus || 'Closed';
            text.textContent = `MARKET ${s.toUpperCase()}`;
            dot.style.background = (s.includes('Open') || s.includes('Live')) ? 'var(--up)' : 'var(--amber)';
        }
    },

    updateProxyBadge(alive) {
        const b = document.getElementById('proxy-badge');
        if (b) {
            b.textContent = `BRIDGE: ${alive ? 'LIVE' : 'DOWN'}`;
            b.style.background = alive ? 'var(--up-soft)' : 'var(--down-soft)';
            b.style.color = alive ? 'var(--up)' : 'var(--down)';
        }
    },

    renderTicker() {
        const container = document.getElementById('indices-ticker');
        if (!container || !this.state.indices.length) return;

        const priority = ['NIFTY 50', 'NIFTY BANK', 'NIFTY FINANCIAL SERVICES', 'NIFTY NEXT 50', 'NIFTY MIDCAP 100'];
        const sorted = [...this.state.indices].sort((a, b) => {
            const ia = priority.indexOf(a.index);
            const ib = priority.indexOf(b.index);
            if (ia !== -1 && ib !== -1) return ia - ib;
            return ia !== -1 ? -1 : (ib !== -1 ? 1 : 0);
        });

        const tickerData = sorted.slice(0, 15);
        if (container.children.length === 0) {
            const getHtml = (data) => data.map(i => `
                <div class="ticker-item" data-index-node="${i.index}">
                    <span class="ticker-label">${i.index}</span>
                    <span class="ticker-value mono">₹${i.last.toLocaleString()}</span>
                    <span class="ticker-change ${i.pChange >= 0 ? 'up' : 'down'}">${i.pChange >= 0 ? '▲' : '▼'} ${Math.abs(i.pChange).toFixed(2)}%</span>
                </div>
            `).join('');
            container.innerHTML = getHtml(tickerData) + getHtml(tickerData);
            return;
        }

        tickerData.forEach(data => {
            const nodes = container.querySelectorAll(`[data-index-node="${data.index}"]`);
            nodes.forEach(node => {
                const valEl = node.querySelector('.ticker-value');
                const chgEl = node.querySelector('.ticker-change');
                if (valEl) valEl.textContent = `₹${data.last.toLocaleString()}`;
                if (chgEl) {
                    chgEl.textContent = `${data.pChange >= 0 ? '▲' : '▼'} ${Math.abs(data.pChange).toFixed(2)}%`;
                    chgEl.className = `ticker-change ${data.pChange >= 0 ? 'up' : 'down'}`;
                }
            });
        });
    },

    async renderMarketPulse() {
        const c = document.getElementById('market-overview');
        if (!c) return;
        try {
            const p = await window.nseApi.getMarketPulse().catch(() => null);
            const pData = p || { trend: 'NEUTRAL', advances: 0, declines: 0, unchanged: 0, ratio: '1.00', newHighs: 0, newLows: 0, volShockers: 0, longBuildups: 0, shortBuildups: 0 };
            const trendClass = pData.trend === 'BULLISH' ? 'tag-bullish' : pData.trend === 'BEARISH' ? 'tag-bearish' : 'tag-neutral';
            c.innerHTML = `
                <div class="pulse-grid">
                    <div class="pulse-stat"><div class="stat-label">Sentiment</div><div class="stat-value"><span class="tag ${trendClass}">${pData.trend}</span></div></div>
                    <div class="pulse-stat"><div class="stat-label">Advances</div><div class="stat-value up">${pData.advances}</div></div>
                    <div class="pulse-stat"><div class="stat-label">Declines</div><div class="stat-value down">${pData.declines}</div></div>
                    <div class="pulse-stat"><div class="stat-label">L. Buildup</div><div class="stat-value up">${pData.longBuildups || 0}</div></div>
                    <div class="pulse-stat"><div class="stat-label">S. Buildup</div><div class="stat-value down">${pData.shortBuildups || 0}</div></div>
                    <div class="pulse-stat"><div class="stat-label">A/D Ratio</div><div class="stat-value">${pData.ratio}</div></div>
                    <div class="pulse-stat"><div class="stat-label">Vol Shockers</div><div class="stat-value" style="color:var(--primary)">${pData.volShockers || 0}</div></div>
                    <div class="pulse-stat"><div class="stat-label">52W High</div><div class="stat-value up">${pData.newHighs}</div></div>
                    <div class="pulse-stat"><div class="stat-label">52W Low</div><div class="stat-value down">${pData.newLows}</div></div>
                    <div class="pulse-stat"><div class="stat-label">Unchanged</div><div class="stat-value">${pData.unchanged}</div></div>
                </div>
            `;
        } catch (e) {
            c.innerHTML = `
                <div class="pulse-grid">
                    <div class="pulse-stat"><div class="stat-label">Sentiment</div><div class="stat-value"><span class="tag tag-neutral">NEUTRAL</span></div></div>
                    <div class="pulse-stat"><div class="stat-label">Advances</div><div class="stat-value up">0</div></div>
                    <div class="pulse-stat"><div class="stat-label">Declines</div><div class="stat-value down">0</div></div>
                    <div class="pulse-stat"><div class="stat-label">L. Buildup</div><div class="stat-value up">0</div></div>
                    <div class="pulse-stat"><div class="stat-label">S. Buildup</div><div class="stat-value down">0</div></div>
                    <div class="pulse-stat"><div class="stat-label">A/D Ratio</div><div class="stat-value">1.00</div></div>
                    <div class="pulse-stat"><div class="stat-label">Vol Shockers</div><div class="stat-value" style="color:var(--primary)">0</div></div>
                    <div class="pulse-stat"><div class="stat-label">52W High</div><div class="stat-value up">0</div></div>
                    <div class="pulse-stat"><div class="stat-label">52W Low</div><div class="stat-value down">0</div></div>
                    <div class="pulse-stat"><div class="stat-label">Unchanged</div><div class="stat-value">0</div></div>
                </div>
            `;
        }
    },

    async renderSectorQuickLook() {
        const c = document.getElementById('sector-quick-look');
        if (!c) return;
        const sectors = await window.nseApi.getSectors().catch(() => []);
        if (!sectors || !sectors.length) {
            c.innerHTML = '<p style="color:var(--text-muted);font-size:0.8rem;text-align:center;padding:1rem;width:100%">Sector data unavailable</p>';
            return;
        }
        c.innerHTML = sectors.slice(0, 8).map(s => `
            <div class="sector-card ${s.change >= 0 ? 'positive' : 'negative'}" onclick="App.showSectorStocks('${s.name}')">
                <div class="sector-name">${s.label}</div>
                <div class="sector-change ${s.change >= 0 ? 'up' : 'down'}">${s.change >= 0 ? '+' : ''}${s.change.toFixed(2)}%</div>
                <div class="sector-price">₹${s.price.toLocaleString()}</div>
            </div>
        `).join('');
    },

    renderMovers() {
        const c = document.getElementById('top-movers-list');
        if (!c) return;
        const data = this.state.movers[this.state.activeMoverTab] || [];
        if (!data || !data.length) {
            c.innerHTML = '<p style="color:var(--text-muted);font-size:0.8rem;text-align:center;padding:1rem">No market movers data</p>';
            return;
        }
        c.innerHTML = data.map(m => `
            <div class="mover-row" data-symbol="${m.symbol}">
                <span class="mover-symbol">${m.symbol}</span>
                <div style="text-align:right">
                    <div class="mover-price">₹${(m.price || 0).toLocaleString()}</div>
                    <div class="mover-change ${m.pChange >= 0 ? 'up' : 'down'}">${m.pChange >= 0 ? '+' : ''}${(m.pChange || 0).toFixed(2)}%</div>
                </div>
            </div>
        `).join('');
    },

    renderWatchlist() {
        const c = document.getElementById('watchlist');
        if (!c) return;
        if (!watchlist.length) { c.innerHTML = '<p style="color:var(--text-muted);font-size:0.8rem;text-align:center;padding:1.5rem">Search and add symbols to your watchlist</p>'; return; }
        c.innerHTML = watchlist.map(s => {
            const p = this.state.watchlistPrices[s] || {};
            return `
                <div class="watchlist-item" data-symbol="${s}">
                    <div class="wl-info">
                        <span class="wl-symbol">${s}</span>
                        <span class="wl-price">${p.lastPrice ? '₹' + p.lastPrice.toLocaleString() : '---'}</span>
                    </div>
                     <div style="display:flex;align-items:center">
                        <span class="wl-change ${(p.pChange || 0) >= 0 ? 'up' : 'down'}">${p.pChange ? (p.pChange >= 0 ? '+' : '') + p.pChange.toFixed(2) + '%' : '--'}</span>
                        <span class="wl-remove" onclick="event.stopPropagation(); App.removeFromWatchlist('${s}')"><i class="fas fa-times"></i></span>
                    </div>
                </div>
            `;
        }).join('');
    },

    async updateWatchlistPrices() {
        for (const s of watchlist.slice(0, 8)) {
            const q = await window.nseApi.getQuote(s);
            if (q) this.state.watchlistPrices[s] = q;
        }
        if (this.state.activeView === 'dashboard') this.renderWatchlist();
    },

    addToWatchlist(symbol) {
        if (!watchlist.includes(symbol)) {
            watchlist.push(symbol);
            if (window.db) db.ref('watchlist').set(watchlist);
            else localStorage.setItem('destrade_watchlist', JSON.stringify(watchlist));
            this.renderWatchlist();
        }
    },

    removeFromWatchlist(symbol) {
        watchlist = watchlist.filter(s => s !== symbol);
        if (window.db) db.ref('watchlist').set(watchlist);
        else localStorage.setItem('destrade_watchlist', JSON.stringify(watchlist));
        this.renderWatchlist();
    },

    // ===== SYMBOL OVERVIEW / DEEP DIVE =====
    async showSymbolOverview(symbol) {
        this.state.activeSymbol = symbol;
        this.switchView('symbol-overview');
        const container = document.getElementById('view-symbol-overview');

        container.innerHTML = `
            <div class="view-header">
                <div class="view-title">
                    <i class="fas fa-chart-line"></i> <span id="overview-symbol">${symbol}</span>
                    <span id="overview-price" class="mono" style="margin-left:1rem; font-size:1.1rem">--</span>
                </div>
                <div class="header-actions" style="display:flex; gap:0.5rem; align-items:center;">
                    <button class="chart-action-btn" onclick="App.showOptionChain('${symbol}')" style="background:var(--up-soft); color:var(--up);"><i class="fas fa-stream"></i> Option Chain</button>
                    <button class="chart-action-btn" onclick="App.toggleSectorAssignment('${symbol}')" style="background:var(--primary-soft); color:var(--primary);"><i class="fas fa-folder-plus"></i> Set Sector</button>
                    <button class="back-btn" onclick="App.switchView('dashboard')"><i class="fas fa-arrow-left"></i> Back</button>
                </div>
            </div>

            <div class="overview-grid">
                <div class="overview-sidebar" style="display:flex; flex-direction:column; gap:1rem">
                    <div class="card glass metrics-card">
                        <div class="card-title">Analysis Snapshot</div>
                        <div id="overview-metrics-content" class="metrics-list">
                            <div class="skeleton-loader" style="height:200px"></div>
                        </div>
                    </div>
                </div>

                <div class="overview-main">
                    <div class="card glass" id="symbol-oi-analysis-container" style="padding: 2.5rem; min-height: 550px; display: flex; flex-direction: column; align-items: center; text-align:center">
                        <div class="skeleton-loader" style="width:100%; height:400px"></div>
                    </div>
                </div>
            </div>
        `;

        this.updateLivePrice();
        this._renderOIGauge('symbol-oi-analysis-container', symbol);
    },

    toggleSectorAssignment(symbol) {
        const modal = document.getElementById('sector-assignment-modal');
        const list = document.getElementById('sector-assignment-list');
        const symEl = document.getElementById('asm-symbol');
        if (!modal || !list || !symEl) return;

        symEl.textContent = symbol;
        const currentSectors = Object.entries(this.state.sectorMapping)
            .filter(([id, stocks]) => stocks.includes(symbol))
            .map(([id]) => id);

        list.innerHTML = Object.keys(this.state.sectorMapping).map(id => `
            <div class="metrics-row" style="cursor:pointer; padding:0.75rem" onclick="App.updateSectorAssignment('${symbol}', '${id}')">
                <span>${id}</span>
                <i class="fas ${currentSectors.includes(id) ? 'fa-check-square' : 'fa-square'}" style="color:${currentSectors.includes(id) ? 'var(--primary)' : 'var(--text-muted)'}"></i>
            </div>
        `).join('');

        modal.classList.add('active');
    },

    async updateSectorAssignment(symbol, sectorId) {
        const mapping = { ...this.state.sectorMapping };
        if (!mapping[sectorId]) mapping[sectorId] = [];

        if (mapping[sectorId].includes(symbol)) {
            mapping[sectorId] = mapping[sectorId].filter(s => s !== symbol);
        } else {
            mapping[sectorId].push(symbol);
        }

        if (window.db) {
            await db.ref('sectors').set(mapping);
        } else {
            this.state.sectorMapping = mapping;
        }

        this.toggleSectorAssignment(symbol);
    },

    async updateLivePrice() {
        if (!this.state.activeSymbol) return;
        const symbol = this.state.activeSymbol;
        let q = await window.nseApi.getQuote(symbol);
        const oi = await window.nseApi.getOIClock(symbol);

        if (!q && oi?.underlying) {
            q = {
                lastPrice: oi.underlying,
                pChange: 0,
                change: 0,
                open: oi.underlying,
                high: oi.underlying,
                low: oi.underlying,
                previousClose: oi.underlying,
                volume: 0
            };
        }
        if (!q) return;

        const el = document.getElementById('overview-price');
        if (el) {
            el.textContent = `₹${q.lastPrice.toLocaleString()}`;
            el.className = `mono ${(q.pChange || 0) >= 0 ? 'up' : 'down'}`;
        }

        // Update Snapshot Metrics
        const metrics = document.getElementById('overview-metrics-content');
        if (metrics) {
            metrics.innerHTML = `
                <div class="metrics-row"><span>LTP</span><b class="${(q.pChange || 0) >= 0 ? 'up' : 'down'}">₹${q.lastPrice.toLocaleString()}</b></div>
                <div class="metrics-row"><span>Change %</span><b class="${(q.pChange || 0) >= 0 ? 'up' : 'down'}">${(q.pChange || 0).toFixed(2)}%</b></div>
                <div class="metrics-row"><span>Volume</span><b>${this.formatNumber(q.volume || 0)}</b></div>
                ${oi ? `<div class="metrics-row"><span>PCR</span><b class="${oi.pcr > 1 ? 'up' : 'down'}">${oi.pcr}</b></div>` : ''}
                <div class="metrics-row"><span>Max Pain</span><b>${oi?.maxPainStrike || '---'}</b></div>
            `;
        }
    },

    // ===== OPTION CHAIN =====
    _ocRefreshTimer: null,
    _ocSymbol: null,

    _stopOCAutoRefresh() {
        if (this._ocRefreshTimer) {
            clearInterval(this._ocRefreshTimer);
            this._ocRefreshTimer = null;
            console.log('[OC] Auto-refresh stopped');
        }
    },

    async changeExpiry(expiry) {
        this.state.activeExpiry = expiry;
        await this.showOptionChain(this.state.activeSymbol, expiry);
    },

    async showOptionChain(symbol = 'NIFTY', expiryDate = '') {
        this.switchView('option-chain');
        this.state.activeSymbol = symbol;
        const clean = symbol.replace('NIFTY 50', 'NIFTY');

        const view = document.getElementById('view-option-chain');
        if (!view) return;

        view.innerHTML = `
            <div class="view-header">
                <div class="view-title" style="display:flex; align-items:center; gap:1rem">
                    <span><i class="fas fa-stream"></i> Option Chain: ${symbol}</span>
                    <select id="oc-expiry-dropdown" onchange="App.changeExpiry(this.value)" style="background:var(--bg-glass); color:var(--text-bright); border:1px solid rgba(255,255,255,0.2); padding:0.3rem 0.6rem; border-radius:6px; font-size:0.8rem; cursor:pointer; outline:none">
                        <option value="">Loading Expiries...</option>
                    </select>
                </div>
                <div style="display:flex; gap:0.5rem">
                    <button class="chart-action-btn" id="oc-greek-toggle" onclick="App.toggleGreeks(this)">
                        <i class="fas fa-calculator"></i> Greeks
                    </button>
                    <button class="back-btn" onclick="App.switchView('dashboard')"><i class="fas fa-arrow-left"></i> Back</button>
                </div>
            </div>
            <div id="oc-content">
                <div class="skeleton-loader" style="height:400px"></div>
            </div>
        `;

        const oi = await window.nseApi.getOIClock(clean, this.state.activeExpiry);
        const content = document.getElementById('oc-content');
        if (!oi) {
            content.innerHTML = '<div class="card glass" style="padding:4rem; text-align:center;">Option Data not available for this symbol.</div>';
            return;
        }

        this.state.activeExpiry = oi.currentExpiry || this.state.activeExpiry;

        if (oi.pcr) {
            this.recordPcr(clean, parseFloat(oi.pcr));
        }

        // Populate Expiry Dropdown
        const expirySelect = document.getElementById('oc-expiry-dropdown');
        if (expirySelect && oi.expiryDates?.length > 0) {
            expirySelect.innerHTML = oi.expiryDates.map(exp => `
                <option value="${exp}" ${exp === oi.currentExpiry ? 'selected' : ''}>Expiry: ${exp}</option>
            `).join('');
        }

        const underlying = oi.underlying || 0;

        content.innerHTML = `
            <div class="card glass oc-top-stats" style="padding:0.75rem 1rem;margin-bottom:1rem;display:flex;gap:1rem;font-size:0.8rem;align-items:center;flex-wrap:wrap;justify-content:space-between">
                <div style="display:flex;gap:0.75rem;align-items:center;flex-wrap:wrap">
                    <span style="color:var(--text-bright);font-weight:700">Underlying: ${underlying ? '₹' + underlying.toLocaleString() : '---'}</span>
                    <span class="pcr-badge ${oi.pcr > 1 ? 'up' : 'down'}" style="font-weight:700">PCR: ${oi.pcr}</span>
                    <span style="color:var(--text-muted)">Max Pain: <b style="color:var(--primary)">${oi.maxPainStrike || '-'}</b></span>
                </div>
                <div style="display:flex;gap:0.75rem;align-items:center;flex-wrap:wrap">
                    <button class="chart-action-btn" onclick="App.togglePcrChart('${clean}')" style="padding:0.35rem 0.75rem; font-size:0.75rem; background:rgba(99,102,241,0.15); color:var(--primary); border:1px solid rgba(99,102,241,0.3); border-radius:6px; font-weight:600">
                        <i class="fas fa-chart-line"></i> Intraday PCR Trend
                    </button>
                    <span style="color:var(--text-muted);font-size:0.7rem"><i class="far fa-clock"></i> ${oi.timestamp}</span>
                </div>
            </div>
            <div id="pcr-chart-container" class="card glass" style="display:none; padding:1.25rem; margin-bottom:1rem">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.75rem; flex-wrap:wrap; gap:0.5rem">
                    <span style="font-size:0.85rem; font-weight:600; color:var(--text-bright)">
                        <i class="fas fa-chart-line" style="color:var(--primary)"></i> Live Intraday Put-Call Ratio (PCR) Stream
                    </span>
                    <div style="font-size:0.75rem; color:var(--text-muted)">
                        <span style="color:#10b981; font-weight:600">■ > 1.0 Bullish</span> &nbsp;|&nbsp; <span style="color:#ef4444; font-weight:600">■ < 1.0 Bearish</span>
                    </div>
                </div>
                <div id="pcr-chart-canvas" style="width:100%; height:180px"></div>
            </div>
            <div class="card glass" style="padding:0;overflow:auto;max-height:calc(100vh - 260px)">
                <table class="pro-table oc-table">
                    <thead>
                        <tr class="oc-main-header">
                            <th colspan="4" class="up oc-header-calls" style="text-align:center">CALLS</th>
                            <th class="oc-header-strike" style="color:var(--primary);text-align:center;width:80px">STRIKE</th>
                            <th colspan="4" class="down oc-header-puts" style="text-align:center">PUTS</th>
                        </tr>
                        <tr class="oc-sub-header">
                            <th class="greek-col" style="display:none">Vega</th>
                            <th class="greek-col" style="display:none">Gamma</th>
                            <th class="greek-col" style="display:none">Theta</th>
                            <th class="greek-col" style="display:none">Delta</th>
                            <th>IV</th><th>OI</th><th title="Change in Open Interest">OI CHG</th><th>LTP</th>
                            <th style="background:rgba(99, 102, 241, 0.05)"></th>
                            <th>LTP</th><th title="Change in Open Interest">OI CHG</th><th>OI</th><th>IV</th>
                            <th class="greek-col" style="display:none">Delta</th>
                            <th class="greek-col" style="display:none">Theta</th>
                            <th class="greek-col" style="display:none">Gamma</th>
                            <th class="greek-col" style="display:none">Vega</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${oi.data.map((r, idx) => {
            const ce = r.CE || {}; const pe = r.PE || {};
            const ceG = ce.greeks || {}; const peG = pe.greeks || {};
            const isITM_CE = r.strikePrice < underlying;
            const isITM_PE = r.strikePrice > underlying;
            const isATM = Math.abs(r.strikePrice - underlying) < 25; // Close to strike (e.g. 50 pt intervals)

            return `
                                <tr class="${isATM ? 'atm-row' : ''}">
                                    <td class="greek-col mono small" style="display:none; color:var(--primary)">${ceG.vega || '-'}</td>
                                    <td class="greek-col mono small" style="display:none; color:var(--primary)">${ceG.gamma || '-'}</td>
                                    <td class="greek-col mono small" style="display:none; color:var(--down)">${ceG.theta || '-'}</td>
                                    <td class="greek-col mono small" style="display:none; color:var(--primary)">${ceG.delta || '-'}</td>
                                    <td class="mono small" style="color:var(--amber); ${isITM_CE ? 'background:rgba(16, 185, 129, 0.05)' : ''}">${(ce.impliedVolatility || 0).toFixed(1)}%</td>
                                    <td style="${isITM_CE ? 'background:rgba(16, 185, 129, 0.05)' : ''}">${this.formatNumber(ce.openInterest)}</td>
                                    <td class="${(ce.changeinOpenInterest || 0) >= 0 ? 'up' : 'down'}" style="${isITM_CE ? 'background:rgba(16, 185, 129, 0.05)' : ''}">${this.formatNumber(ce.changeinOpenInterest)}</td>
                                    <td class="mono" style="${isITM_CE ? 'background:rgba(16, 185, 129, 0.05); font-weight:600' : ''}">₹${(ce.lastPrice || 0).toFixed(2)}</td>
                                    
                                    <td class="strike-cell">${r.strikePrice}</td>
                                    
                                    <td class="mono" style="${isITM_PE ? 'background:rgba(239, 68, 68, 0.05); font-weight:600' : ''}">₹${(pe.lastPrice || 0).toFixed(2)}</td>
                                    <td class="${(pe.changeinOpenInterest || 0) >= 0 ? 'up' : 'down'}" style="${isITM_PE ? 'background:rgba(239, 68, 68, 0.05)' : ''}">${this.formatNumber(pe.changeinOpenInterest)}</td>
                                    <td style="${isITM_PE ? 'background:rgba(239, 68, 68, 0.05)' : ''}">${this.formatNumber(pe.openInterest)}</td>
                                    <td class="mono small" style="color:var(--amber); ${isITM_PE ? 'background:rgba(239, 68, 68, 0.05)' : ''}">${(pe.impliedVolatility || 0).toFixed(1)}%</td>
                                    <td class="greek-col mono small" style="display:none; color:var(--primary)">${peG.delta || '-'}</td>
                                    <td class="greek-col mono small" style="display:none; color:var(--down)">${peG.theta || '-'}</td>
                                    <td class="greek-col mono small" style="display:none; color:var(--primary)">${peG.gamma || '-'}</td>
                                    <td class="greek-col mono small" style="display:none; color:var(--primary)">${peG.vega || '-'}</td>
                                </tr>
                            `;
        }).join('')}
                    </tbody>
                </table>
            </div>
        `;

        // Scroll to ATM & auto-center horizontal scroll on STRIKE column on mobile
        setTimeout(() => {
            const tableCard = document.querySelector('.oc-table')?.closest('.card');
            if (tableCard) {
                const strikeHeader = document.querySelector('.oc-header-strike');
                if (strikeHeader) {
                    const scrollLeft = strikeHeader.offsetLeft - (tableCard.clientWidth / 2) + (strikeHeader.clientWidth / 2);
                    tableCard.scrollLeft = Math.max(0, scrollLeft);
                }
            }

            const rows = document.querySelectorAll('.oc-table tbody tr');
            let closestRow = null;
            let minDiff = Infinity;

            rows.forEach(row => {
                const strike = parseFloat(row.querySelector('.strike-cell')?.textContent);
                const diff = Math.abs(strike - underlying);
                if (diff < minDiff) {
                    minDiff = diff;
                    closestRow = row;
                }
            });

            if (closestRow) {
                closestRow.classList.add('atm-row');
                closestRow.scrollIntoView({ behavior: 'auto', block: 'center' });
            }
        }, 100);

        // Start 5s auto-refresh for live option chain data
        this._startOCAutoRefresh(clean);
    },

    _startOCAutoRefresh(symbol) {
        if (this._ocTimer) {
            clearInterval(this._ocTimer);
            this._ocTimer = null;
        }
        this._ocTimer = setInterval(() => {
            if (this.state.activeView === 'option-chain') {
                this.silentlyUpdateOptionChain(symbol);
            } else {
                clearInterval(this._ocTimer);
                this._ocTimer = null;
            }
        }, 300000); // 5-minute auto refresh for option chain
    },

    async silentlyUpdateOptionChain(symbol = 'NIFTY') {
        const clean = symbol.replace('NIFTY 50', 'NIFTY');
        const oi = await window.nseApi.getOIClock(clean, this.state.activeExpiry);
        if (!oi) return;

        const underlying = oi.underlying || 0;
        const container = document.getElementById('oc-content');
        if (!container) return;

        // Update top bar stats
        const topBar = container.querySelector('.card.glass:first-child');
        if (topBar) {
            topBar.innerHTML = `
                <div style="display:flex;gap:0.75rem;align-items:center;flex-wrap:wrap">
                    <span style="color:var(--text-bright);font-weight:700">Underlying: ${underlying ? '₹' + underlying.toLocaleString() : '---'}</span>
                    <span class="pcr-badge ${oi.pcr > 1 ? 'up' : 'down'}" style="font-weight:700">PCR: ${oi.pcr}</span>
                    <span style="color:var(--text-muted)">Max Pain: <b style="color:var(--primary)">${oi.maxPainStrike || '-'}</b></span>
                </div>
                <div style="display:flex;gap:0.75rem;align-items:center;flex-wrap:wrap">
                    <button class="chart-action-btn" onclick="App.togglePcrChart()" style="padding:0.35rem 0.75rem; font-size:0.75rem; background:rgba(99,102,241,0.15); color:var(--primary); border:1px solid rgba(99,102,241,0.3); border-radius:6px; font-weight:600">
                        <i class="fas fa-chart-line"></i> Intraday PCR Trend
                    </button>
                    <span style="color:var(--text-muted);font-size:0.7rem"><i class="far fa-clock"></i> ${oi.timestamp}</span>
                </div>
            `;
        }

        const tbody = document.querySelector('.oc-table tbody');
        if (tbody) {
            tbody.innerHTML = oi.data.map((r, idx) => {
                const ce = r.CE || {}; const pe = r.PE || {};
                const ceG = ce.greeks || {}; const peG = pe.greeks || {};
                const isITM_CE = r.strikePrice < underlying;
                const isITM_PE = r.strikePrice > underlying;
                const isATM = Math.abs(r.strikePrice - underlying) < 25;

                return `
                    <tr class="${isATM ? 'atm-row' : ''}">
                        <td class="greek-col mono small" style="display:none; color:var(--primary)">${ceG.vega || '-'}</td>
                        <td class="greek-col mono small" style="display:none; color:var(--primary)">${ceG.gamma || '-'}</td>
                        <td class="greek-col mono small" style="display:none; color:var(--down)">${ceG.theta || '-'}</td>
                        <td class="greek-col mono small" style="display:none; color:var(--primary)">${ceG.delta || '-'}</td>
                        <td class="mono small" style="color:var(--amber); ${isITM_CE ? 'background:rgba(16, 185, 129, 0.05)' : ''}">${(ce.impliedVolatility || 0).toFixed(1)}%</td>
                        <td style="${isITM_CE ? 'background:rgba(16, 185, 129, 0.05)' : ''}">${this.formatNumber(ce.openInterest)}</td>
                        <td class="${(ce.changeinOpenInterest || 0) >= 0 ? 'up' : 'down'}" style="${isITM_CE ? 'background:rgba(16, 185, 129, 0.05)' : ''}">${this.formatNumber(ce.changeinOpenInterest)}</td>
                        <td class="mono" style="${isITM_CE ? 'background:rgba(16, 185, 129, 0.05); font-weight:600' : ''}">₹${(ce.lastPrice || 0).toFixed(2)}</td>
                        
                        <td class="strike-cell">${r.strikePrice}</td>
                        
                        <td class="mono" style="${isITM_PE ? 'background:rgba(239, 68, 68, 0.05); font-weight:600' : ''}">₹${(pe.lastPrice || 0).toFixed(2)}</td>
                        <td class="${(pe.changeinOpenInterest || 0) >= 0 ? 'up' : 'down'}" style="${isITM_PE ? 'background:rgba(239, 68, 68, 0.05)' : ''}">${this.formatNumber(pe.changeinOpenInterest)}</td>
                        <td style="${isITM_PE ? 'background:rgba(239, 68, 68, 0.05)' : ''}">${this.formatNumber(pe.openInterest)}</td>
                        <td class="mono small" style="color:var(--amber); ${isITM_PE ? 'background:rgba(239, 68, 68, 0.05)' : ''}">${(pe.impliedVolatility || 0).toFixed(1)}%</td>
                        <td class="greek-col mono small" style="display:none; color:var(--primary)">${peG.delta || '-'}</td>
                        <td class="greek-col mono small" style="display:none; color:var(--down)">${peG.theta || '-'}</td>
                        <td class="greek-col mono small" style="display:none; color:var(--primary)">${peG.gamma || '-'}</td>
                        <td class="greek-col mono small" style="display:none; color:var(--primary)">${peG.vega || '-'}</td>
                    </tr>
                `;
            }).join('');

            const btn = document.getElementById('oc-greek-toggle');
            if (btn && btn.classList.contains('active')) {
                document.querySelectorAll('.greek-col').forEach(c => c.style.display = 'table-cell');
            }
        }
    },

    toggleGreeks(btn) {
        const active = btn.classList.toggle('active');
        const display = active ? 'table-cell' : 'none';
        const colspan = active ? 8 : 4;
        document.querySelectorAll('.greek-col').forEach(c => c.style.display = display);
        document.querySelectorAll('.oc-header-calls').forEach(c => c.colSpan = colspan);
        document.querySelectorAll('.oc-header-puts').forEach(c => c.colSpan = colspan);
    },

    getISTInfo(dateObj) {
        const d = dateObj || new Date();
        const dateStr = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        const timeStr = d.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });

        const parts = new Intl.DateTimeFormat('en-US', {
            timeZone: 'Asia/Kolkata',
            hour: 'numeric',
            minute: 'numeric',
            hour12: false
        }).formatToParts(d);

        let hour = 0, min = 0;
        parts.forEach(p => {
            if (p.type === 'hour') hour = parseInt(p.value, 10);
            if (p.type === 'minute') min = parseInt(p.value, 10);
        });

        const dayName = d.toLocaleDateString('en-US', { timeZone: 'Asia/Kolkata', weekday: 'short' });
        const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(dayName);

        return { dateStr, timeStr, hour, min, day, totalMin: (hour * 60) + min };
    },

    getISTDate() {
        return new Date();
    },

    getISTDateStr(dateObj) {
        const target = dateObj || new Date();
        return target.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    },

    getISTTimeString(dateObj) {
        const target = dateObj || new Date();
        return target.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
    },

    isWeekend(istDate = new Date()) {
        const info = this.getISTInfo(istDate);
        return info.day === 0 || info.day === 6;
    },

    getLastTradingDateStr(fromDateObj) {
        const d = fromDateObj ? new Date(fromDateObj.getTime()) : new Date();
        d.setDate(d.getDate() - 1);
        let info = this.getISTInfo(d);
        while (info.day === 0 || info.day === 6) {
            d.setDate(d.getDate() - 1);
            info = this.getISTInfo(d);
        }
        return info.dateStr;
    },

    getTargetTradingDateStr() {
        const info = this.getISTInfo();

        // Weekend (Saturday or Sunday) -> Use last Friday
        if (info.day === 0 || info.day === 6) {
            return this.getLastTradingDateStr();
        }

        // Before 09:15 AM IST on a weekday -> Use previous trading day
        if (info.totalMin < (9 * 60 + 15)) {
            return this.getLastTradingDateStr();
        }

        // During/After 09:15 AM IST on a weekday -> Use today
        return info.dateStr;
    },

    initFirebaseTimeEngine(sym) {
        try {
            if (!window.firebase || typeof window.firebase.database !== 'function') return;

            // Real-time Multi-Device PCR Stream Listener
            const cleanSym = (sym || this.state.activeSymbol || 'NIFTY').replace('NIFTY 50', 'NIFTY').replace('NIFTY BANK', 'BANKNIFTY').toUpperCase();
            const dateStr = this.getTargetTradingDateStr();
            const streamPath = `pcr_history/${cleanSym}/${dateStr}`;

            if (this._fbActiveStreamPath === streamPath) return;
            if (this._fbActiveStreamRef) {
                try { this._fbActiveStreamRef.off(); } catch (e) { }
            }

            const db = (window.getFirebaseDbForSymbol ? window.getFirebaseDbForSymbol(cleanSym) : null) || (window.firebase && window.firebase.database ? window.firebase.database() : null);
            if (!db) return;
            this._fbActiveStreamPath = streamPath;
            this._fbActiveStreamRef = db.ref(streamPath);

            this._fbActiveStreamRef.on('value', (snapshot) => {
                if (snapshot.exists()) {
                    const val = snapshot.val();
                    const list = Array.isArray(val) ? val : Object.values(val);
                    if (list && list.length > 0) {
                        if (typeof this.state.pcrHistory !== 'object' || Array.isArray(this.state.pcrHistory)) {
                            this.state.pcrHistory = {};
                        }
                        // Merge intelligently without losing existing ticks
                        const current = this.state.pcrHistory[cleanSym] || [];
                        const mergedMap = new Map();
                        [...list, ...current].forEach(item => {
                            if (item && item.time) mergedMap.set(item.time, item);
                        });
                        const sortedList = Array.from(mergedMap.values()).sort((a, b) => a.time - b.time);
                        this.state.pcrHistory[cleanSym] = sortedList;

                        if (this.state.activeView === 'pcr-analytics' && (cleanSym === (this.state.pcrAnalyticsSymbol || 'NIFTY'))) {
                            this.renderPcrAnalyticsChartCanvas(cleanSym);
                            this.renderPcrSnapshotsTable(cleanSym);
                        } else if ((this.state.activeView === 'oi-clock' || this.state.activeView === 'option-chain' || this.state.activeView === 'symbol-overview') && (this.state.activeSymbol || 'NIFTY').toUpperCase().includes(cleanSym)) {
                            this.renderPcrChartCanvas(cleanSym);
                        }
                    }
                }
            }, () => { });
        } catch (e) {
            console.warn('Firebase Time Engine Warning:', e.message);
        }
    },

    getTodayISTStartSec(targetDateStr) {
        const target = targetDateStr || this.getTargetTradingDateStr() || this.getISTDateStr();
        if (!target || !target.includes('-')) return 0;
        const [yr, mo, dy] = target.split('-').map(Number);
        const startMs = Date.UTC(yr, mo - 1, dy, 0, 0, 0) - (5.5 * 3600 * 1000);
        return Math.floor(startMs / 1000);
    },

    sanitize5MinPcrList(rawList) {
        if (!Array.isArray(rawList)) return [];
        const valid = rawList.filter(item => item && typeof item === 'object' && typeof item.value === 'number' && !isNaN(item.value) && item.value > 0);
        if (valid.length === 0) return [];

        // Sort strictly ascending by epoch timestamp
        valid.sort((a, b) => (a.time || a.timestamp || 0) - (b.time || b.timestamp || 0));

        // Find latest timestamp in dataset and keep all ticks from that same trading session (within 16 hours)
        const maxTimeSec = Math.max(...valid.map(t => t.time || (t.timestamp ? Math.floor(t.timestamp / 1000) : 0)));
        const sessionCutoff = maxTimeSec > 0 ? (maxTimeSec - (16 * 3600)) : 0;

        const cleanMap = new Map();
        for (const item of valid) {
            let timeSec = item.time || (item.timestamp ? Math.floor(item.timestamp / 1000) : 0);
            if (!timeSec) continue;

            // Anchor to active session of the dataset itself (timezone-proof)
            if (sessionCutoff > 0 && timeSec < sessionCutoff) continue;

            let str = (item.timeStr || '').trim();
            if (!str || /^\d{2}:\d{2}$/.test(str)) {
                const d = new Date(timeSec * 1000);
                str = d.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });
            }

            cleanMap.set(timeSec, {
                time: timeSec,
                timeStr: str,
                value: parseFloat(item.value),
                spot: parseFloat(item.spot) || 0
            });
        }

        const sorted = Array.from(cleanMap.values()).sort((a, b) => a.time - b.time);
        const validSpots = sorted.map(d => d.spot).filter(s => s > 0);
        if (validSpots.length > 0) {
            const firstValid = validSpots[0];
            const lastValid = validSpots[validSpots.length - 1];
            let current = firstValid;
            sorted.forEach(d => {
                if (d.spot > 0) current = d.spot;
                else d.spot = current || lastValid;
            });
        }

        return sorted;
    },

    async prefillIntradayPcrHistory(sym) {
        const cleanSym = sym.replace('NIFTY 50', 'NIFTY').replace('NIFTY BANK', 'BANKNIFTY').toUpperCase();
        if (typeof this.state.pcrHistory !== 'object' || Array.isArray(this.state.pcrHistory)) {
            this.state.pcrHistory = {};
        }

        let targetDateStr = this.getTargetTradingDateStr();
        this.initFirebaseTimeEngine(cleanSym);

        let loadedList = [];
        const primaryUrl = window.getFirebaseUrlForSymbol ? window.getFirebaseUrlForSymbol(cleanSym) : 'https://destrade-default-rtdb.firebaseio.com';
        const fallbackUrl = primaryUrl.includes('destrade-2')
            ? (window.FIREBASE_URL_1 || 'https://destrade-default-rtdb.firebaseio.com')
            : (window.FIREBASE_URL_2 || 'https://destrade-2-default-rtdb.firebaseio.com');

        const tryFetchDate = async (dStr) => {
            if (!dStr) return [];
            try {
                const res = await fetch(`${primaryUrl}/pcr_history/${cleanSym}/${dStr}.json?t=${Date.now()}`, { cache: 'no-store' });
                if (res.ok) {
                    const val = await res.json();
                    if (val) {
                        const list = this.sanitize5MinPcrList(Array.isArray(val) ? val : Object.values(val));
                        if (list.length > 0) return list;
                    }
                }
            } catch (e) { }

            try {
                const resFb = await fetch(`${fallbackUrl}/pcr_history/${cleanSym}/${dStr}.json?t=${Date.now()}`, { cache: 'no-store' });
                if (resFb.ok) {
                    const val = await resFb.json();
                    if (val) {
                        const list = this.sanitize5MinPcrList(Array.isArray(val) ? val : Object.values(val));
                        if (list.length > 0) return list;
                    }
                }
            } catch (e) { }

            return [];
        };

        // 1. Try target trading date
        loadedList = await tryFetchDate(targetDateStr);

        // 2. Fallback: If no ticks yet for target date (e.g. before market open), fetch previous trading day
        if (loadedList.length < 1) {
            const prevDateStr = this.getLastTradingDateStr();
            if (prevDateStr && prevDateStr !== targetDateStr) {
                loadedList = await tryFetchDate(prevDateStr);
            }
        }

        // 3. Fallback to Web SDK if REST failed
        if (loadedList.length < 1 && window.firebase) {
            try {
                const dbTarget = window.getFirebaseDbForSymbol ? window.getFirebaseDbForSymbol(cleanSym) : (window.db1 || window.db);
                if (dbTarget) {
                    let snapshot = await dbTarget.ref(`pcr_history/${cleanSym}/${targetDateStr}`).once('value');
                    if (!snapshot.exists()) {
                        const prevDate = this.getLastTradingDateStr();
                        if (prevDate) snapshot = await dbTarget.ref(`pcr_history/${cleanSym}/${prevDate}`).once('value');
                    }
                    if (snapshot.exists()) {
                        const val = snapshot.val();
                        loadedList = this.sanitize5MinPcrList(Array.isArray(val) ? val : Object.values(val));
                    }
                }
            } catch (e) { }
        }

        this.state.pcrHistory[cleanSym] = loadedList;
        if (this.state.activeView === 'pcr-analytics') {
            this.renderPcrAnalyticsChartCanvas(cleanSym);
            this.renderPcrSnapshotsTable(cleanSym);
        } else {
            this.renderPcrChartCanvas(cleanSym);
        }
    },

    recordPcr(symbol, pcrVal, underlying = 0) {
        if (!symbol || isNaN(pcrVal) || pcrVal <= 0) return;

        const ist = this.getISTDate();
        const day = ist.getDay();
        if (day === 0 || day === 6) return; // Skip weekends

        const totalMin = (ist.getHours() * 60) + ist.getMinutes();
        if (totalMin < (9 * 60 + 10) || totalMin > (15 * 60 + 40)) return; // Only record during market hours (09:10 - 15:40)

        const sym = symbol.replace('NIFTY 50', 'NIFTY').replace('NIFTY BANK', 'BANKNIFTY').toUpperCase();

        if (typeof this.state.pcrHistory !== 'object' || Array.isArray(this.state.pcrHistory)) {
            this.state.pcrHistory = {};
        }
        if (!this.state.pcrHistory[sym]) {
            this.state.pcrHistory[sym] = [];
        }

        let list = this.sanitize5MinPcrList(this.state.pcrHistory[sym]);
        const nowSec = Math.floor(Date.now() / 1000);
        const timeStr = this.getISTTimeString();
        const lastEntry = list[list.length - 1];

        // Write new tick whenever PCR or Spot value actually changed (no time gate)
        const pcrChanged = !lastEntry || lastEntry.value !== parseFloat(pcrVal);
        const spotChanged = !lastEntry || lastEntry.spot !== (parseFloat(underlying) || 0);

        if (pcrChanged || spotChanged) {
            list.push({ time: nowSec, timeStr: timeStr, value: parseFloat(pcrVal), spot: parseFloat(underlying) || 0 });
            if (list.length > 2500) list.shift();

            this.state.pcrHistory[sym] = list;

            const dateStr = this.getISTDateStr();
            const todayKey = 'destrade_pcr_hist_' + dateStr;
            try {
                localStorage.setItem(todayKey, JSON.stringify(this.state.pcrHistory));
            } catch (e) { }

            // MERGE with existing Firebase data
            const targetDb = (typeof window.getFirebaseDbForSymbol === 'function')
                ? window.getFirebaseDbForSymbol(sym)
                : (window.db1 || (window.firebase && window.firebase.database ? window.firebase.database() : null));

            if (targetDb && (!this._lastFbPush || Date.now() - this._lastFbPush > 5000)) {
                this._lastFbPush = Date.now();
                const fbRef = targetDb.ref(`pcr_history/${sym}/${dateStr}`);
                fbRef.once('value').then(snapshot => {
                    let serverList = [];
                    if (snapshot.exists()) {
                        const val = snapshot.val();
                        serverList = Array.isArray(val) ? val : Object.values(val);
                    }
                    const mergedMap = new Map();
                    [...serverList, ...list].forEach(item => {
                        if (item && item.time) mergedMap.set(item.time, item);
                    });
                    const merged = Array.from(mergedMap.values())
                        .filter(x => x && typeof x.value === 'number' && x.value > 0)
                        .sort((a, b) => a.time - b.time)
                        .slice(-500);
                    this.state.pcrHistory[sym] = merged;
                    fbRef.set(merged).catch(() => { });

                    // Also update pcr_snapshot for real-time 30s Market Bias
                    const latestTick = merged[merged.length - 1];
                    if (latestTick) {
                        const targetTime = latestTick.time - 3600;
                        let tick1hAgo = merged[0];
                        let minDelta = Math.abs(tick1hAgo.time - targetTime);
                        for (let i = 1; i < merged.length - 1; i++) {
                            const delta = Math.abs(merged[i].time - targetTime);
                            if (delta < minDelta) { minDelta = delta; tick1hAgo = merged[i]; }
                        }
                        targetDb.ref(`pcr_snapshot/${sym}`).set({
                            cur: { time: latestTick.time, value: latestTick.value, spot: latestTick.spot, timeStr: latestTick.timeStr },
                            h1: { time: tick1hAgo.time, value: tick1hAgo.value, spot: tick1hAgo.spot },
                            len: merged.length
                        }).catch(() => { });
                    }
                }).catch(() => { });
            }
        }

        if (this.state.activeView === 'pcr-analytics') {
            this.renderPcrAnalyticsChartCanvas(sym);
        } else if ((this.state.activeView === 'oi-clock' || this.state.activeView === 'symbol-overview') && (this.state.activeSymbol || 'NIFTY').toUpperCase().includes(sym)) {
            this.renderPcrChartCanvas(sym);
        }
    },

    togglePcrChart(targetSymbol) {
        const cont = document.getElementById('pcr-chart-container');
        if (!cont) return;
        const visible = cont.style.display !== 'none';
        cont.style.display = visible ? 'none' : 'block';
        if (!visible) {
            const sym = targetSymbol || this.state.activeSymbol || 'NIFTY';
            this.renderPcrChartCanvas(sym);
        }
    },

    renderPcrChartCanvas(targetSymbol) {
        const container = document.getElementById('pcr-chart-canvas');
        if (!container) return;

        const sym = (targetSymbol || this.state.activeSymbol || 'NIFTY').replace('NIFTY 50', 'NIFTY').replace('NIFTY BANK', 'BANKNIFTY').toUpperCase();

        let rawList = [];
        if (this.state.pcrHistory && typeof this.state.pcrHistory === 'object' && !Array.isArray(this.state.pcrHistory)) {
            rawList = this.state.pcrHistory[sym] || [];
        }

        // Sanitize & deduplicate to strict 5-minute ticks
        let data = this.sanitize5MinPcrList(rawList);
        if (this._liveSnapshot && this._liveSnapshot[sym]) {
            const norm = this.normalizeSnapshotItem(this._liveSnapshot[sym]);
            if (norm && norm.curVal > 0) {
                const curVal = norm.curVal;
                const curSpot = norm.curSpot;
                const curTime = norm.curTime || Math.floor(Date.now() / 1000);
                const curTimeStr = norm.curTimeStr || this.getISTTimeString();
                const lastTickTime = data.length > 0 ? (data[data.length - 1].time || 0) : 0;
                if (curTime && curTime > lastTickTime) {
                    data = [...data, {
                        time: curTime,
                        timeStr: curTimeStr,
                        value: parseFloat(curVal),
                        spot: parseFloat(curSpot) || 0
                    }];
                }
            }
        }
        this.state.pcrHistory[sym] = data;

        if (!data || data.length < 1) {
            container.innerHTML = `<div style="color:var(--text-muted);font-size:0.8rem;text-align:center;padding-top:60px"><i class="fas fa-spinner fa-spin"></i> Synchronizing intraday stream for ${sym}...</div>`;
            this.prefillIntradayPcrHistory(sym);
            return;
        }

        const dpr = window.devicePixelRatio || 1;
        const width = container.clientWidth || 340;
        const height = container.clientHeight || 200;
        container.innerHTML = `<canvas id="pcr-canvas-element" width="${Math.round(width * dpr)}" height="${Math.round(height * dpr)}" style="width:${width}px; height:${height}px; cursor:crosshair; touch-action:none"></canvas>`;
        const canvas = document.getElementById('pcr-canvas-element');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        ctx.scale(dpr, dpr);

        const values = data.map(d => d.value);
        const rawMin = Math.min(...values);
        const rawMax = Math.max(...values);
        const padding = Math.max(0.03, (rawMax - rawMin) * 0.18);
        const minVal = Math.max(0.1, rawMin - padding);
        const maxVal = (rawMax === rawMin) ? (rawMax + 0.1) : (rawMax + padding);

        const spots = data.map(d => parseFloat(d.spot) || 0).filter(s => s > 0);
        const hasSpot = spots.length > 1;
        const spotMin = hasSpot ? Math.min(...spots) * 0.999 : 0;
        const spotMax = hasSpot ? Math.max(...spots) * 1.001 : 1;

        const paddingLeft = 42;
        const paddingRight = hasSpot ? 55 : 45;
        const paddingTop = 22;
        const paddingBottom = 28;
        const chartW = width - paddingLeft - paddingRight;
        const chartH = height - paddingTop - paddingBottom;

        const pts = data.map((d, i) => {
            const x = (data.length === 1) ? (paddingLeft + chartW / 2) : (paddingLeft + (i / (data.length - 1)) * chartW);
            const y = paddingTop + chartH * (1 - (d.value - minVal) / (maxVal - minVal || 1));
            const spotY = hasSpot ? paddingTop + chartH * (1 - ((parseFloat(d.spot) || 0) - spotMin) / ((spotMax - spotMin) || 1)) : 0;
            return { x, y, spotY, val: d.value, spot: parseFloat(d.spot) || 0, timeStr: d.timeStr || '--' };
        });

        let hoverIdx = null;

        const drawChart = () => {
            ctx.clearRect(0, 0, width, height);

            // 1. Draw Horizontal Gridlines & Y-Axis Labels
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
            ctx.lineWidth = 1;
            ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
            ctx.font = '10px monospace';
            ctx.textAlign = 'right';

            const gridSteps = 4;
            for (let g = 0; g <= gridSteps; g++) {
                const ratio = g / gridSteps;
                const y = paddingTop + chartH * (1 - ratio);
                const val = (minVal + ratio * (maxVal - minVal)).toFixed(2);

                ctx.beginPath();
                ctx.moveTo(paddingLeft, y);
                ctx.lineTo(width - paddingRight, y);
                ctx.stroke();

                ctx.fillText(val, paddingLeft - 6, y + 3);

                if (hasSpot) {
                    const spotVal = Math.round(spotMin + ratio * (spotMax - spotMin));
                    ctx.textAlign = 'left';
                    ctx.fillStyle = 'rgba(56, 189, 248, 0.7)';
                    ctx.fillText('₹' + spotVal, width - paddingRight + 6, y + 3);
                    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
                    ctx.textAlign = 'right';
                }
            }

            // 2. Draw Spot Price Line (Subtle Cyan Overlay) if available
            if (hasSpot && pts.length > 1) {
                ctx.beginPath();
                ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
                ctx.lineWidth = 1.5;
                ctx.setLineDash([3, 3]);
                ctx.moveTo(pts[0].x, pts[0].spotY);
                for (let i = 1; i < pts.length; i++) {
                    ctx.lineTo(pts[i].x, pts[i].spotY);
                }
                ctx.stroke();
                ctx.setLineDash([]);
            }

            // 3. Smooth Area Gradient Fill for PCR
            const lastPt = pts[pts.length - 1];
            const isBullish = lastPt.val >= 1.0;
            const grad = ctx.createLinearGradient(0, paddingTop, 0, height - paddingBottom);
            if (isBullish) {
                grad.addColorStop(0, 'rgba(16, 185, 129, 0.28)');
                grad.addColorStop(1, 'rgba(16, 185, 129, 0.01)');
            } else {
                grad.addColorStop(0, 'rgba(239, 68, 68, 0.28)');
                grad.addColorStop(1, 'rgba(239, 68, 68, 0.01)');
            }

            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 0; i < pts.length - 1; i++) {
                const xc = (pts[i].x + pts[i + 1].x) / 2;
                const yc = (pts[i].y + pts[i + 1].y) / 2;
                ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
            }
            ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
            ctx.lineTo(pts[pts.length - 1].x, height - paddingBottom);
            ctx.lineTo(pts[0].x, height - paddingBottom);
            ctx.closePath();
            ctx.fillStyle = grad;
            ctx.fill();

            // 4. Smooth Bezier Curved PCR Line Graph (Razor Sharp)
            ctx.beginPath();
            ctx.lineWidth = 2.5;
            ctx.strokeStyle = isBullish ? '#10b981' : '#ef4444';

            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 0; i < pts.length - 1; i++) {
                const xc = (pts[i].x + pts[i + 1].x) / 2;
                const yc = (pts[i].y + pts[i + 1].y) / 2;
                ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
            }
            ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
            ctx.stroke();
            ctx.shadowBlur = 0; // reset shadow

            // 5. Live Endpoint Pulse Dot
            ctx.beginPath();
            ctx.arc(lastPt.x, lastPt.y, 4, 0, Math.PI * 2);
            ctx.fillStyle = isBullish ? '#10b981' : '#ef4444';
            ctx.fill();

            ctx.fillStyle = isBullish ? '#10b981' : '#ef4444';
            ctx.font = 'bold 10px monospace';
            ctx.textAlign = 'left';
            ctx.fillText(`PCR ${lastPt.val.toFixed(4)}`, lastPt.x + 6, lastPt.y + 3);

            // 6. Interactive Crosshair & Tooltip Overlay
            if (hoverIdx !== null && pts[hoverIdx]) {
                const hp = pts[hoverIdx];

                // Vertical Crosshair Line
                ctx.beginPath();
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
                ctx.lineWidth = 1;
                ctx.setLineDash([2, 2]);
                ctx.moveTo(hp.x, paddingTop);
                ctx.lineTo(hp.x, height - paddingBottom);
                ctx.stroke();
                ctx.setLineDash([]);

                // Highlighted Data Point
                ctx.beginPath();
                ctx.arc(hp.x, hp.y, 6, 0, Math.PI * 2);
                ctx.fillStyle = hp.val >= 1.0 ? '#10b981' : '#ef4444';
                ctx.fill();
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 2;
                ctx.stroke();

                // Floating Glass Tooltip Box
                const tipText = `Time: ${hp.timeStr} | PCR: ${hp.val.toFixed(4)}${hp.spot ? ` | Spot: ₹${hp.spot.toLocaleString()}` : ''}`;
                ctx.font = 'bold 10px sans-serif';
                const textW = ctx.measureText(tipText).width + 16;
                let tipX = hp.x - textW / 2;
                if (tipX < paddingLeft) tipX = paddingLeft;
                if (tipX + textW > width - paddingRight) tipX = width - paddingRight - textW;

                const tipY = paddingTop + 4;

                ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
                ctx.strokeStyle = 'rgba(99, 102, 241, 0.5)';
                ctx.lineWidth = 1;
                ctx.beginPath();
                if (typeof ctx.roundRect === 'function') ctx.roundRect(tipX, tipY, textW, 22, 6);
                else ctx.rect(tipX, tipY, textW, 22);
                ctx.fill();
                ctx.stroke();

                ctx.fillStyle = '#f8fafc';
                ctx.textAlign = 'left';
                ctx.fillText(tipText, tipX + 8, tipY + 15);
            }

            // 7. Timeline Labels at Bottom (09:15 to 15:30)
            ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
            ctx.font = '9px monospace';
            ctx.textAlign = 'left';
            ctx.fillText(pts[0].timeStr || '09:15', paddingLeft, height - 6);
            ctx.textAlign = 'center';
            if (hasSpot) {
                ctx.fillStyle = 'rgba(56, 189, 248, 0.7)';
                ctx.fillText('── Spot Price Overlay', width / 2, height - 6);
                ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
            }
            ctx.textAlign = 'right';
            ctx.fillText(pts[pts.length - 1].timeStr || '15:30', width - paddingRight, height - 6);
        };

        const updateHover = (e) => {
            const rect = canvas.getBoundingClientRect();
            const clientX = e.clientX || (e.touches && e.touches[0] && e.touches[0].clientX);
            if (!clientX) return;
            const mouseX = clientX - rect.left;
            if (mouseX >= paddingLeft && mouseX <= width - paddingRight) {
                const ratio = (mouseX - paddingLeft) / chartW;
                hoverIdx = Math.min(pts.length - 1, Math.max(0, Math.round(ratio * (pts.length - 1))));
            } else {
                hoverIdx = null;
            }
            drawChart();
        };

        canvas.onmousemove = updateHover;
        canvas.ontouchmove = updateHover;
        drawChart();

        // 8. Render NiftyTrader-style Intraday History Table below chart
        let tableEl = document.getElementById('pcr-intraday-table-container');
        if (!tableEl) {
            const parent = container.parentElement;
            if (parent) {
                tableEl = document.createElement('div');
                tableEl.id = 'pcr-intraday-table-container';
                tableEl.style.cssText = 'margin-top:1.25rem; overflow-x:auto; border-top:1px solid rgba(255,255,255,0.08); padding-top:1rem;';
                parent.appendChild(tableEl);
            }
        }
        if (tableEl) {
            const reversedData = [...data].reverse();
            tableEl.innerHTML = `
                <div style="font-size:0.85rem; font-weight:700; color:var(--text-bright); margin-bottom:0.75rem; display:flex; justify-content:space-between; align-items:center;">
                    <span><i class="fas fa-list-alt" style="color:var(--primary)"></i> Intraday PCR History Snapshots</span>
                    <span style="font-size:0.75rem; font-weight:400; color:var(--text-muted)">${data.length} snapshots recorded today</span>
                </div>
                <table class="pro-table" style="width:100%; font-size:0.78rem; border-collapse:collapse;">
                    <thead>
                        <tr style="background:rgba(15, 23, 42, 0.6); color:var(--text-muted); text-align:left;">
                            <th style="padding:0.5rem 0.75rem;">Time (IST)</th>
                            <th style="padding:0.5rem 0.75rem; text-align:right;">OI PCR</th>
                            <th style="padding:0.5rem 0.75rem; text-align:center;">Sentiment</th>
                            <th style="padding:0.5rem 0.75rem; text-align:right;">Spot Price</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${reversedData.map(d => {
                const valNum = (d && typeof d.value === 'number' && !isNaN(d.value)) ? d.value : 0;
                const isBull = valNum >= 1.0;
                const valStr = valNum ? valNum.toFixed(4) : '0.0000';
                const spotNum = parseFloat(d.spot) || 0;
                return `
                                <tr style="border-bottom:1px solid rgba(255,255,255,0.04)">
                                    <td style="padding:0.5rem 0.75rem; font-family:monospace; color:var(--text-bright)">${d.timeStr || '--'}</td>
                                    <td style="padding:0.5rem 0.75rem; text-align:right; font-weight:700; color:${isBull ? '#10b981' : '#ef4444'}">${valStr}</td>
                                    <td style="padding:0.5rem 0.75rem; text-align:center;">
                                        <span class="badge ${isBull ? 'up' : 'down'}" style="font-size:0.7rem; padding:0.15rem 0.5rem;">
                                            ${isBull ? 'Bullish (Put Higher)' : 'Bearish (Call Higher)'}
                                        </span>
                                    </td>
                                    <td style="padding:0.5rem 0.75rem; text-align:right; font-family:monospace; color:var(--primary)">${spotNum ? '₹' + spotNum.toLocaleString() : '---'}</td>
                                </tr>
                            `;
            }).join('')}
                    </tbody>
                </table>
            `;
        }
    },

    // ===== INTRADAY SCAN TIMELINE LOG MODAL =====
    scanLogFilter: 'all', // 'all', 'bull', 'bear', 'dual'

    openScanHistoryModal() {
        const modal = document.getElementById('scan-history-modal');
        if (modal) {
            modal.classList.add('active');
            this.renderScanHistoryTimeline();
        }
    },

    filterScanHistoryLog(filter) {
        this.scanLogFilter = filter || 'all';
        const btns = ['all', 'bull', 'bear', 'dual', 'spike'];
        btns.forEach(b => {
            const btn = document.getElementById(`scan-log-btn-${b}`);
            if (btn) {
                const isActive = (b === this.scanLogFilter);
                btn.classList.toggle('active', isActive);
                btn.style.background = isActive ? (b === 'spike' ? 'rgba(245, 158, 11, 0.25)' : 'rgba(56, 189, 248, 0.2)') : 'rgba(255,255,255,0.05)';
                btn.style.borderColor = isActive ? (b === 'spike' ? '#f59e0b' : '#38bdf8') : 'rgba(255,255,255,0.1)';
                btn.style.color = isActive ? (b === 'spike' ? '#f59e0b' : '#38bdf8') : 'var(--text-muted)';
            }
        });
        this.renderScanHistoryTimeline();
    },

    parseTimeToMinutes(timeStr) {
        if (!timeStr || typeof timeStr !== 'string') return 0;
        const match = timeStr.match(/(\d+):(\d+)(?::(\d+))?\s*(AM|PM)/i);
        if (!match) return 0;
        let hrs = parseInt(match[1], 10);
        const mins = parseInt(match[2], 10);
        const ampm = match[4].toUpperCase();
        if (ampm === 'PM' && hrs < 12) hrs += 12;
        if (ampm === 'AM' && hrs === 12) hrs = 0;
        return hrs * 60 + mins;
    },

    calculateDualSpikePowerScore(pcrMult, spotMult) {
        const raw = (pcrMult * spotMult) * (pcrMult + spotMult);
        let score = Math.round(45 + (Math.log2(raw + 1) * 7.5));
        return Math.min(97, Math.max(50, score));
    },

    renderScanHistoryTimeline() {
        const container = document.getElementById('scan-history-modal-body');
        if (!container) return;

        const pcrHist = this.state.pcrHistory || {};
        const symbols = Object.keys(pcrHist);
        const filterMode = this.scanLogFilter || 'all';

        const timeMap = {};
        const lastTriggeredMins = {}; // Track symbol -> last triggered minute to enforce 30m cooling off

        symbols.forEach(sym => {
            const rawList = pcrHist[sym];
            if (!Array.isArray(rawList) || rawList.length < 4) return;

            const cleanList = this.sanitize5MinPcrList(rawList);
            if (cleanList.length < 4) return;

            // Compute All-Day Average 5-Min Tick Shifts for this symbol
            let sumPcrDiff = 0, sumSpotDiff = 0, cnt = 0;
            for (let k = 1; k < cleanList.length; k++) {
                sumPcrDiff += Math.abs(cleanList[k].value - cleanList[k - 1].value);
                sumSpotDiff += Math.abs((cleanList[k].spot || 0) - (cleanList[k - 1].spot || 0));
                cnt++;
            }
            const avgPcrDiff = cnt > 0 ? (sumPcrDiff / cnt) : 0.001;
            const avgSpotDiff = cnt > 0 ? (sumSpotDiff / cnt) : 1.0;

            // Scan every tick
            for (let i = 3; i < cleanList.length; i++) {
                const cur = cleanList[i];
                const prev = cleanList[i - 3]; // 15m window
                const tickPrev = cleanList[i - 1]; // Single tick (5m)

                const timeStr = cur.timeStr || '--';
                const tickMins = this.parseTimeToMinutes(timeStr);

                const pcrCur = cur.value;
                const pcrPrev = prev.value;
                const pcrDiff = pcrCur - pcrPrev;
                const pcrPct = pcrPrev > 0 ? ((pcrDiff / pcrPrev) * 100) : 0;

                const spotCur = cur.spot || 0;
                const spotPrev = prev.spot || 0;
                const spotDiff = (spotCur && spotPrev) ? (spotCur - spotPrev) : 0;
                const spotPct = spotPrev > 0 ? ((spotDiff / spotPrev) * 100) : 0;

                // Single Tick Shift Analysis
                const singlePcrDiff = pcrCur - tickPrev.value;
                const singleSpotDiff = (spotCur && tickPrev.spot) ? (spotCur - tickPrev.spot) : 0;

                // 1. Strict Dual Trend Alignment Guard:
                // Single tick movement AND 15-minute trend MUST move in the exact same direction!
                const isBullishAligned = (singleSpotDiff > 0 && spotDiff > 0) && (singlePcrDiff > 0 && pcrDiff > 0);
                const isBearishAligned = (singleSpotDiff < 0 && spotDiff < 0) && (singlePcrDiff < 0 && pcrDiff < 0);

                const pcrMultiplier = avgPcrDiff > 0 ? (Math.abs(singlePcrDiff) / avgPcrDiff) : 0;
                const spotMultiplier = avgSpotDiff > 0 ? (Math.abs(singleSpotDiff) / avgSpotDiff) : 0;
                const avgMultiplier = (pcrMultiplier + spotMultiplier) / 2;

                // 2. Strict PCR Floor Guard & Volatility Floor:
                // PCR MUST have a real feelable movement (>= 0.8% PCR change or >= 0.003 absolute shift)!
                const isSignificantPcr = Math.abs(pcrPct) >= 0.8 || Math.abs(pcrDiff) >= 0.003;
                const isSignificantSpot = Math.abs(spotPct) >= 0.15;

                // Genuine Dual Tick Spike ONLY:
                // Must be trend-aligned, feelable PCR shift, significant price movement, and both PCR & Spot multipliers >= 1.2x of day average!
                const isDualSpike = (isBullishAligned || isBearishAligned) && isSignificantPcr && isSignificantSpot && (pcrMultiplier >= 1.2 && spotMultiplier >= 1.2);

                if (!isDualSpike) continue; // REMOVE ALL DEFAULT SIGNALS! ONLY KEEP DUAL TICK SPIKES!

                // 3. 30-Minute Symbol Cooling-Off Rule:
                // If this symbol already triggered a signal in the last 30 minutes, suppress it to prevent repeated clutter!
                if (lastTriggeredMins[sym] && (tickMins - lastTriggeredMins[sym]) < 30) {
                    continue;
                }
                lastTriggeredMins[sym] = tickMins;

                if (!timeMap[timeStr]) timeMap[timeStr] = [];

                const type = isBullishAligned ? 'BULLISH' : 'BEARISH';
                const tag = isBullishAligned ? '🚀 PURE DUAL SURGE' : '📉 PURE DUAL CRASH';
                const tagBg = isBullishAligned ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)';
                const tagColor = isBullishAligned ? '#10b981' : '#ef4444';

                // HARMONIC DUAL SCORE: Geometric mean of Spot % AND PCR %!
                const absSpotPct = Math.abs(spotPct);
                const absPcrPct = Math.abs(pcrPct);
                const harmonicPct = Math.sqrt(absSpotPct * absPcrPct);
                const baseScore = 52 + (Math.log10(1 + harmonicPct) * 36);
                const multBonus = Math.min(8, Math.max(0, (avgMultiplier - 1.0) * 3.5));
                const powerScore = Math.min(97, Math.max(50, Math.round(baseScore + multBonus)));

                timeMap[timeStr].push({
                    symbol: sym,
                    type,
                    tag,
                    tagBg,
                    tagColor,
                    pcrCur,
                    pcrDiff,
                    pcrPct,
                    spotCur,
                    spotDiff,
                    spotPct,
                    isDualSpike: true,
                    pcrMultiplier,
                    spotMultiplier,
                    powerScore,
                    score: powerScore
                });
            }
        });

        // Sort timestamps chronologically descending (Latest time of day first)
        const sortedTimeObjects = Object.keys(timeMap).map(t => ({
            timeStr: t,
            mins: this.parseTimeToMinutes(t)
        })).sort((a, b) => b.mins - a.mins);

        let totalEvents = 0;
        let html = '';

        sortedTimeObjects.forEach(item => {
            const t = item.timeStr;
            let events = timeMap[t] || [];

            if (filterMode === 'bull') events = events.filter(e => e.type === 'BULLISH');
            else if (filterMode === 'bear') events = events.filter(e => e.type === 'BEARISH');
            else if (filterMode === 'dual') events = events.filter(e => e.tag.includes('DUAL'));
            else if (filterMode === 'spike') events = events.filter(e => e.isDualSpike);

            if (events.length === 0) return;
            totalEvents += events.length;

            if (filterMode === 'spike') {
                events.sort((a, b) => b.powerScore - a.powerScore);
            } else {
                events.sort((a, b) => b.score - a.score);
            }

            html += `
                <div style="margin-bottom: 1rem; background: rgba(15, 23, 42, 0.6); border: 1px solid rgba(255,255,255,0.06); border-radius: 10px; padding: 0.75rem 1rem;">
                    <div style="font-weight: 800; font-size: 0.88rem; color: #38bdf8; margin-bottom: 0.6rem; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,0.06); padding-bottom: 0.4rem;">
                        <span><i class="far fa-clock"></i> ${t} IST</span>
                        <span style="font-size: 0.72rem; padding: 0.1rem 0.4rem; background: rgba(56,189,248,0.15); border-radius: 4px; color: #38bdf8; font-weight:700;">${events.length} Signals</span>
                    </div>

                    <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 0.5rem;">
            `;

            events.forEach(e => {
                const pcrDiffStr = (e.pcrDiff > 0 ? '+' : '') + e.pcrDiff.toFixed(4);
                const spotDiffStr = (e.spotDiff > 0 ? '+' : '') + e.spotDiff.toFixed(2);
                const spotPctStr = (e.spotPct > 0 ? '+' : '') + Number(e.spotPct).toFixed(2) + '%';

                const scorePill = `<span style="font-family:'JetBrains Mono',monospace; font-weight:800; font-size:0.75rem; color:${e.tagColor}; background:${e.tagBg}; padding:0.15rem 0.45rem; border-radius:6px; border:1px solid ${e.tagColor}50;">${e.powerScore || e.score}<span style="font-size:0.65rem; opacity:0.75;">/100</span></span>`;

                html += `
                    <div onclick="document.getElementById('scan-history-modal').classList.remove('active'); App.switchView('pcr-analytics'); App.changePcrSymbol('${e.symbol}');"
                         style="background: rgba(0,0,0,0.3); border: 1px solid ${e.tagColor}30; border-radius: 6px; padding: 0.5rem 0.65rem; cursor: pointer; transition: all 0.18s;"
                         onmouseover="this.style.borderColor='${e.tagColor}'; this.style.transform='translateY(-1px)';"
                         onmouseout="this.style.borderColor='${e.tagColor}30'; this.style.transform='none';">
                        
                        <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 0.25rem;">
                            <div style="font-weight: 700; color: #f8fafc; font-size: 0.85rem; display: flex; align-items: center; gap: 0.35rem;">
                                ${e.symbol}
                                <span style="font-size: 0.55rem; padding: 0.08rem 0.35rem; border-radius: 3px; font-weight: 800; background: ${e.tagBg}; color: ${e.tagColor};">${e.tag}</span>
                            </div>
                            ${scorePill}
                        </div>

                        <div style="display: flex; align-items: center; justify-content: space-between; font-size: 0.7rem; color: var(--text-muted);">
                            <span>Spot: <strong style="color: #f8fafc;">₹${e.spotCur ? e.spotCur.toLocaleString() : '---'}</strong></span>
                            <span style="color: ${e.spotDiff >= 0 ? '#10b981' : '#ef4444'}; font-weight:700;">${spotDiffStr} (${spotPctStr})</span>
                        </div>

                        <div style="display: flex; align-items: center; justify-content: space-between; font-size: 0.7rem; color: var(--text-muted); margin-top: 0.15rem;">
                            <span>PCR: <strong style="color: #38bdf8;">${e.pcrCur.toFixed(4)}</strong></span>
                            <span style="color: ${e.pcrDiff >= 0 ? '#10b981' : '#ef4444'}; font-weight:700;">15m: ${pcrDiffStr}</span>
                        </div>
                    </div>
                `;
            });

            html += `
                    </div>
                </div>
            `;
        });

        if (totalEvents === 0) {
            container.innerHTML = `
                <div style="text-align:center; padding: 3rem 1rem; color: var(--text-muted); font-size: 0.85rem;">
                    <i class="fas fa-history" style="font-size: 1.8rem; margin-bottom: 0.5rem; opacity: 0.5;"></i><br>
                    No historical scan signals recorded for the selected filter yet.
                </div>
            `;
            return;
        }

        container.innerHTML = html;
    },

    phoneAlertsEnabled: localStorage.getItem('destrade_phone_alerts') !== 'false',
    alertCooldowns: {},

    async autoInitNotificationPermissions() {
        const LN = this.getLocalNotificationsPlugin();
        if (LN && typeof LN.requestPermissions === 'function') {
            try {
                await LN.requestPermissions();
            } catch (e) { }
        }
        if ('Notification' in window && Notification.permission === 'default') {
            try {
                await Notification.requestPermission();
            } catch (e) { }
        }
        await this.initAndroidNotificationChannel();
        this.initCapacitorPushNotifications();
    },

    getLocalNotificationsPlugin() {
        if (window.Capacitor) {
            if (window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications) {
                return window.Capacitor.Plugins.LocalNotifications;
            }
            if (typeof window.Capacitor.registerPlugin === 'function') {
                try {
                    const plugin = window.Capacitor.registerPlugin('LocalNotifications');
                    if (plugin) return plugin;
                } catch (e) { }
            }
        }
        return null;
    },

    initCapacitorPushNotifications() {
        if (!window.Capacitor) return;
        const Push = (window.Capacitor.Plugins && window.Capacitor.Plugins.PushNotifications) ? window.Capacitor.Plugins.PushNotifications : null;
        if (!Push) return;

        try {
            if (typeof Push.requestPermissions === 'function') {
                Push.requestPermissions().then(result => {
                    if (result && (result.receive === 'granted' || result.display === 'granted')) {
                        Push.register();
                    }
                }).catch(() => { });
            } else if (typeof Push.register === 'function') {
                Push.register();
            }

            Push.addListener('registration', token => {
                console.log('📱 FCM Native Push Token:', token.value);
                if (token && token.value) {
                    const devId = localStorage.getItem('destrade_device_id') || ('dev_' + Math.floor(Math.random() * 1000000));
                    localStorage.setItem('destrade_device_id', devId);
                    if (window.firebase && window.firebase.database) {
                        window.firebase.database().ref(`fcm_tokens/${devId}`).set({ token: token.value, updatedAt: Date.now() }).catch(() => { });
                    }
                }
            });

            Push.addListener('registrationError', error => {
                console.warn('FCM Push Registration Error:', error);
            });

            Push.addListener('pushNotificationReceived', notification => {
                console.log('🔔 Push Received in App:', notification);
                this.sendPhoneNotification(notification.title || 'Destrade Alert', notification.body || '');
            });
        } catch (e) {
            console.warn('PushNotifications registration notice:', e);
        }
    },

    async initAndroidNotificationChannel() {
        const LN = this.getLocalNotificationsPlugin();
        if (!LN || typeof LN.createChannel !== 'function') return;
        try {
            await LN.createChannel({
                id: 'destrade_high_alerts',
                name: 'Destrade Breakout Alerts',
                description: 'High priority notifications for 70+ Power Score stock breakouts',
                importance: 5, // MAX importance (makes sound, banner & vibration)
                visibility: 1, // PUBLIC
                sound: 'beep.wav',
                vibration: true,
                lights: true,
                lightColor: '#10b981'
            });
            console.log('✅ Android Notification Channel destrade_high_alerts initialized!');
        } catch (e) {
            console.warn('Channel creation error:', e);
        }
    },

    async togglePhoneAlerts() {
        if (!this.phoneAlertsEnabled) {
            await this.autoInitNotificationPermissions();
            this.phoneAlertsEnabled = true;
            localStorage.setItem('destrade_phone_alerts', 'true');
            this.showToast('🔔 Phone Alerts Enabled for Power Scores > 70!');
            await this.sendPhoneNotification('⚡ Destrade Phone Alerts Active!', 'You will receive instant phone notifications whenever any stock crosses 70+ Power Score!');
        } else {
            this.phoneAlertsEnabled = false;
            localStorage.setItem('destrade_phone_alerts', 'false');
            this.showToast('🔕 Phone Alerts Disabled');
        }
        this.updatePhoneAlertsButtonUI();
    },

    updatePhoneAlertsButtonUI() {
        const btn = document.getElementById('btn-toggle-phone-alerts');
        if (!btn) return;
        if (this.phoneAlertsEnabled) {
            btn.style.background = 'rgba(16, 185, 129, 0.2)';
            btn.style.border = '1px solid #10b981';
            btn.style.color = '#10b981';
            btn.innerHTML = '<i class="fas fa-bell"></i> 🔔 Alerts ON (>70 Score)';
        } else {
            btn.style.background = 'rgba(245, 158, 11, 0.15)';
            btn.style.border = '1px solid rgba(245, 158, 11, 0.4)';
            btn.style.color = '#f59e0b';
            btn.innerHTML = '<i class="fas fa-bell"></i> 🔔 Phone Alerts (>70 Score)';
        }
    },

    _lastGlobalNotificationTime: 0,
    biasAlertCooldowns: {},

    async sendPhoneNotification(title, body) {
        if (!this.phoneAlertsEnabled) return;

        // Anti-Spam Rate Limiter: 15 seconds (15,000 ms) minimum between notifications
        const now = Date.now();
        if (now - this._lastGlobalNotificationTime < 15 * 1000) {
            console.log('🔕 Notification rate limited (less than 15s since last notification)');
            return;
        }
        this._lastGlobalNotificationTime = now;

        // 1. Web Audio Beep Tone Alert
        try {
            const ctx = new (window.AudioContext || window.webkitAudioContext)();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(880, ctx.currentTime);
            gain.gain.setValueAtTime(0.3, ctx.currentTime);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start();
            osc.stop(ctx.currentTime + 0.35);
        } catch (e) { }

        // 2. Native Capacitor Android Notification
        const LN = this.getLocalNotificationsPlugin();
        if (LN && typeof LN.schedule === 'function') {
            try {
                await this.initAndroidNotificationChannel();

                const notifId = Math.floor(Math.random() * 900000) + 100000;
                const notifObj = {
                    notifications: [{
                        title: title,
                        body: body,
                        id: notifId,
                        schedule: { at: new Date(Date.now() + 200) },
                        channelId: 'destrade_high_alerts',
                        smallIcon: 'ic_launcher',
                        iconColor: '#10b981'
                    }]
                };

                const res = await LN.schedule(notifObj);
                console.log('✅ Android Capacitor LocalNotification Scheduled:', res);
                return;
            } catch (e) {
                console.warn('Capacitor local notification schedule failed:', e);
            }
        }

        // 3. Web Browser System Notification
        if ('Notification' in window && Notification.permission === 'granted') {
            try {
                new Notification(title, {
                    body: body,
                    icon: 'https://destrade-default-rtdb.firebaseio.com/favicon.ico'
                });
            } catch (e) { }
        }
    },

    checkAndTriggerHighPowerAlert(item) {
        if (!this.phoneAlertsEnabled || item.powerScore < 75) return; // Strict 75+ Power Score threshold

        const now = Date.now();
        const lastSent = this.alertCooldowns[item.symbol] || 0;
        // 30-minute cooldown per symbol
        if (now - lastSent < 30 * 60 * 1000) return;

        this.alertCooldowns[item.symbol] = now;

        const isBull = item.tag.includes('SURGE') || item.spotDiff >= 0;
        const emoji = isBull ? '🚀' : '📉';
        const spotPctStr = (item.spotPct > 0 ? '+' : '') + item.spotPct.toFixed(2) + '%';
        const pcrDiffStr = (item.pcrDiff > 0 ? '+' : '') + item.pcrDiff.toFixed(4);

        const title = `${emoji} ${item.symbol} (${item.powerScore}/100 Power Score)`;
        const body = `Spot: ₹${item.spotCur ? item.spotCur.toLocaleString() : '---'} (${spotPctStr}) | PCR: ${pcrDiffStr}. ${item.tag}!`;

        this.sendPhoneNotification(title, body);
    },

    compute1HourMarketBiasList() {
        const pcrHist = this.state.pcrHistory || {};
        const symbols = Object.keys(pcrHist);
        const bullList = [];
        const bearList = [];

        symbols.forEach(sym => {
            const rawList = pcrHist[sym];
            if (!Array.isArray(rawList) || rawList.length < 2) return;

            const cleanList = this.sanitize5MinPcrList(rawList);
            if (cleanList.length < 2) return;

            const latest = cleanList[cleanList.length - 1];
            const oldest = cleanList[0];

            // REQUIREMENT 1: Must have at least 30 minutes of tick history to evaluate 1-hour PCR shift!
            if ((latest.time - oldest.time) < 1800) return;

            // REQUIREMENT 2: Find tick closest to 1 hour ago (~3600 seconds prior)
            const targetTime = latest.time - 3600;
            let tick1hAgo = cleanList[0];
            let minDelta = Math.abs(tick1hAgo.time - targetTime);

            for (let i = 1; i < cleanList.length - 1; i++) {
                const delta = Math.abs(cleanList[i].time - targetTime);
                if (delta < minDelta) {
                    minDelta = delta;
                    tick1hAgo = cleanList[i];
                }
            }

            const pcrCur = latest.value;
            const pcr1h = tick1hAgo.value;
            const pcr1hDiff = pcrCur - pcr1h;
            const pcr1hPct = pcr1h > 0 ? ((pcr1hDiff / pcr1h) * 100) : 0;

            const spotCur = latest.spot || 0;
            const spot1h = tick1hAgo.spot || 0;
            const spot1hDiff = (spotCur && spot1h) ? (spotCur - spot1h) : 0;
            const spot1hPct = spot1h > 0 ? ((spot1hDiff / spot1h) * 100) : 0;

            const item = {
                symbol: sym,
                pcrCur,
                pcr1h,
                pcr1hDiff,
                pcr1hPct,
                spotCur,
                spot1hDiff,
                spot1hPct,
                timeStr: latest.timeStr || ''
            };

            // Categorize by Pure PCR Direction over the last 1 hour
            if (pcr1hDiff > 0) bullList.push(item);
            if (pcr1hDiff < 0) bearList.push(item);
        });

        // Rank strictly by 1-Hour PCR Shift magnitude (Pure PCR Movers)
        bullList.sort((a, b) => b.pcr1hDiff - a.pcr1hDiff);  // Highest positive PCR expansion first
        bearList.sort((a, b) => a.pcr1hDiff - b.pcr1hDiff);  // Highest negative PCR collapse first

        return {
            bull: bullList,
            bear: bearList,
            topBull: bullList.slice(0, 5),
            topBear: bearList.slice(0, 5)
        };
    },

    previousTop5Bias: { bull: [], bear: [] },

    checkAndTriggerTop5BiasAlerts(topBull, topBear) {
        if (!this.phoneAlertsEnabled) return;

        const currentBullSyms = topBull.map(x => x.symbol);
        const currentBearSyms = topBear.map(x => x.symbol);

        // First run initialization: set baseline
        if (this.previousTop5Bias.bull.length === 0 && this.previousTop5Bias.bear.length === 0) {
            this.previousTop5Bias = { bull: currentBullSyms, bear: currentBearSyms };
            return;
        }

        const now = Date.now();

        // Check new Bullish Leaders
        topBull.forEach((item, idx) => {
            // Require minimum PCR shift magnitude: |pcr1hDiff| >= 0.0250 or |pcr1hPct| >= 3.0%
            const absDiff = Math.abs(item.pcr1hDiff);
            const absPct = Math.abs(item.pcr1hPct);
            if (absDiff < 0.0250 && absPct < 3.0) return;

            const lastSent = this.biasAlertCooldowns[item.symbol] || 0;
            // 30-minute cooldown PER SYMBOL for bias alerts
            if (now - lastSent < 30 * 60 * 1000) return;

            if (!this.previousTop5Bias.bull.includes(item.symbol)) {
                this.biasAlertCooldowns[item.symbol] = now;
                const rank = idx + 1;
                const tfName = item.tfLabel || '1-Hour';
                const pcr1hDiffStr = (item.pcr1hDiff > 0 ? '+' : '') + item.pcr1hDiff.toFixed(4);
                const pcr1hPctStr = (item.pcr1hPct > 0 ? '+' : '') + item.pcr1hPct.toFixed(1) + '%';
                const title = `🟢 NEW ${tfName.toUpperCase()} BIAS LEADER (#${rank}): ${item.symbol}`;
                const body = `${item.symbol} entered Top 5 Bullish Bias Leaders! ${tfName} PCR Shift: ${pcr1hDiffStr} (${pcr1hPctStr}) | Spot: ₹${item.spotCur ? item.spotCur.toLocaleString() : '---'}.`;

                this.sendPhoneNotification(title, body);
                this.showToast(`🎯 New Top ${rank} Bullish Bias Leader: ${item.symbol}!`);
            }
        });

        // Check new Bearish Leaders
        topBear.forEach((item, idx) => {
            // Require minimum PCR shift magnitude: |pcr1hDiff| >= 0.0250 or |pcr1hPct| >= 3.0%
            const absDiff = Math.abs(item.pcr1hDiff);
            const absPct = Math.abs(item.pcr1hPct);
            if (absDiff < 0.0250 && absPct < 3.0) return;

            const lastSent = this.biasAlertCooldowns[item.symbol] || 0;
            // 30-minute cooldown PER SYMBOL for bias alerts
            if (now - lastSent < 30 * 60 * 1000) return;

            if (!this.previousTop5Bias.bear.includes(item.symbol)) {
                this.biasAlertCooldowns[item.symbol] = now;
                const rank = idx + 1;
                const tfName = item.tfLabel || '1-Hour';
                const pcr1hDiffStr = (item.pcr1hDiff > 0 ? '+' : '') + item.pcr1hDiff.toFixed(4);
                const pcr1hPctStr = (item.pcr1hPct > 0 ? '+' : '') + item.pcr1hPct.toFixed(1) + '%';
                const title = `🔴 NEW ${tfName.toUpperCase()} BIAS LEADER (#${rank}): ${item.symbol}`;
                const body = `${item.symbol} entered Top 5 Bearish Bias Leaders! ${tfName} PCR Shift: ${pcr1hDiffStr} (${pcr1hPctStr}) | Spot: ₹${item.spotCur ? item.spotCur.toLocaleString() : '---'}.`;

                this.sendPhoneNotification(title, body);
                this.showToast(`🎯 New Top ${rank} Bearish Bias Leader: ${item.symbol}!`);
            }
        });

        // Update stored previous Top 5
        this.previousTop5Bias = { bull: currentBullSyms, bear: currentBearSyms };
    },

    radarMode: '1hr',

    setRadarMode(mode) {
        this.radarMode = mode;
        const btnDual = document.getElementById('radar-mode-dual');
        const btn1hr = document.getElementById('radar-mode-1hr');

        if (btnDual && btn1hr) {
            if (mode === '1hr') {
                btnDual.style.background = 'transparent';
                btnDual.style.color = 'var(--text-muted)';
                btn1hr.style.background = 'rgba(56, 189, 248, 0.2)';
                btn1hr.style.color = '#38bdf8';
            } else {
                btnDual.style.background = 'rgba(16, 185, 129, 0.2)';
                btnDual.style.color = '#10b981';
                btn1hr.style.background = 'transparent';
                btn1hr.style.color = 'var(--text-muted)';
            }
        }
        this.renderPcrIntradayScreener();
    },

    setBiasTimeframe(tf) {
        const valid = ['5m', '15m', '30m', '1h'];
        if (!valid.includes(tf)) tf = '1h';
        if (!this.state) this.state = {};
        this.state.biasTimeframe = tf;
        try {
            localStorage.setItem('destrade_bias_tf', tf);
        } catch (e) { }

        // Preserve user's current radarMode (dual vs 1hr)
        if (!this.radarMode) this.radarMode = '1hr';
        const btnDual = document.getElementById('radar-mode-dual');
        const btn1hr = document.getElementById('radar-mode-1hr');
        if (btnDual && btn1hr) {
            if (this.radarMode === 'dual') {
                btnDual.style.background = 'rgba(16, 185, 129, 0.2)';
                btnDual.style.color = '#10b981';
                btn1hr.style.background = 'transparent';
                btn1hr.style.color = 'var(--text-muted)';
            } else {
                btnDual.style.background = 'transparent';
                btnDual.style.color = 'var(--text-muted)';
                btn1hr.style.background = 'rgba(56, 189, 248, 0.2)';
                btn1hr.style.color = '#38bdf8';
            }
        }

        valid.forEach(t => {
            const btn = document.getElementById(`tf-btn-${t}`);
            if (btn) {
                const isActive = (t === tf);
                btn.style.background = isActive ? 'rgba(56, 189, 248, 0.25)' : 'transparent';
                btn.style.color = isActive ? '#38bdf8' : 'var(--text-muted)';
                btn.style.borderColor = isActive ? '#38bdf8' : 'rgba(255, 255, 255, 0.1)';
                btn.style.fontWeight = isActive ? '800' : '600';
            }
        });

        this.renderPcrIntradayScreener();
    },

    // ===== INTRADAY PCR & PRICE MOMENTUM RADAR (Dashboard) =====
    renderPcrIntradayScreener() {
        const container = document.getElementById('pcr-intraday-screener-content');
        if (!container) return;

        const pcrHist = this.state.pcrHistory || {};
        const symbols = Object.keys(pcrHist);
        const tf = (this.state && this.state.biasTimeframe) || '1h';

        // Use fast snapshot-based multi-timeframe bias when available
        const bias1h = this.computeMarketBiasFromSnapshot(tf) || this.compute1HourMarketBiasList();
        const tfLabel = bias1h.tfLabel || '1-Hour';
        const shortTf = tfLabel.replace('-Hour', 'H').replace('-Min', 'M').toUpperCase();

        // Highlight current timeframe button UI
        ['5m', '15m', '30m', '1h'].forEach(t => {
            const btn = document.getElementById(`tf-btn-${t}`);
            if (btn) {
                const isActive = (t === tf);
                btn.style.background = isActive ? 'rgba(56, 189, 248, 0.25)' : 'transparent';
                btn.style.color = isActive ? '#38bdf8' : 'var(--text-muted)';
                btn.style.borderColor = isActive ? '#38bdf8' : 'rgba(255, 255, 255, 0.1)';
                btn.style.fontWeight = isActive ? '800' : '600';
            }
        });

        // Always check for Bias Notifications
        if (this.phoneAlertsEnabled) {
            this.checkAndTriggerTop5BiasAlerts(bias1h.topBull, bias1h.topBear);
        }

        let topBull = [];
        let topBear = [];

        if (this.radarMode === '1hr') {
            topBull = bias1h.topBull;
            topBear = bias1h.topBear;
        } else {
            // Live Dual Action Mode directly from snapshot using active timeframe (defaulting to 15m)
            const snapDual = this.computeDualActionFromSnapshot(tf);
            topBull = snapDual.topBull;
            topBear = snapDual.topBear;

            // Off-market / weekend fallback: if 0 live breakouts, fallback to Market Bias so values always display!
            if (topBull.length === 0 && topBear.length === 0) {
                topBull = bias1h.topBull;
                topBear = bias1h.topBear;
            }
        }

        if (topBull.length === 0 && topBear.length === 0) {
            container.innerHTML = `
                <div style="text-align:center; padding: 2rem; color: var(--text-muted); font-size: 0.85rem;">
                    <i class="fas fa-bolt" style="font-size: 1.5rem; color: #f59e0b; margin-bottom: 0.5rem;"></i><br>
                    Scanning live 5-minute ticks for Pure Dual Action (PCR & Price synchronized breakouts)...
                </div>
            `;
            return;
        }

        const renderRows = (list, isBull) => {
            if (list.length === 0) {
                return `<div style="text-align:center; padding:1.5rem; color:var(--text-muted); font-size:0.78rem;">No ${isBull ? 'bullish' : 'bearish'} shifts active in selected mode.</div>`;
            }

            return list.map((item, idx) => {
                if (this.radarMode === '1hr') {
                    const pcr1hDiffStr = (item.pcr1hDiff > 0 ? '+' : '') + item.pcr1hDiff.toFixed(4);
                    const pcr1hPctStr = (item.pcr1hPct > 0 ? '+' : '') + item.pcr1hPct.toFixed(1) + '%';
                    const spot1hDiffStr = (item.spot1hDiff > 0 ? '+' : '') + item.spot1hDiff.toFixed(2);
                    const spot1hPctStr = (item.spot1hPct > 0 ? '+' : '') + item.spot1hPct.toFixed(2) + '%';
                    const tagColor = isBull ? '#10b981' : '#ef4444';
                    const tagBg = isBull ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)';

                    return `
                        <div class="radar-row" onclick="App.switchView('pcr-analytics'); App.changePcrSymbol('${item.symbol}');"
                             style="display: flex; align-items: center; justify-content: space-between; background: rgba(15, 23, 42, 0.75); border: 1px solid rgba(255,255,255,0.06); border-radius: 8px; padding: 0.6rem 0.85rem; cursor: pointer; transition: all 0.18s;"
                             onmouseover="this.style.borderColor='${tagColor}80'; this.style.transform='translateX(${isBull ? '3px' : '-3px'})';"
                             onmouseout="this.style.borderColor='rgba(255,255,255,0.06)'; this.style.transform='none';">
                            
                            <div style="display: flex; align-items: center; gap: 0.6rem;">
                                <div style="width: 22px; height: 22px; border-radius: 50%; background: ${tagBg}; color: ${tagColor}; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 0.72rem;">
                                    #${idx + 1}
                                </div>
                                <div>
                                    <div style="font-weight: 700; color: #f8fafc; font-size: 0.88rem; display: flex; align-items: center; gap: 0.35rem; flex-wrap: wrap;">
                                        ${item.symbol}
                                        <span style="font-size: 0.58rem; padding: 0.1rem 0.35rem; border-radius: 3px; font-weight: 800; background: ${tagBg}; color: ${tagColor}; border: 1px solid ${tagColor}40;">
                                            ${isBull ? `🎯 ${shortTf} PCR RALLY` : `🎯 ${shortTf} PCR DROP`}
                                        </span>
                                    </div>
                                    <div style="font-size: 0.7rem; color: var(--text-muted); display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap;">
                                        <span>PCR: <strong style="color: #38bdf8;">${item.pcrCur.toFixed(3)}</strong> <span style="opacity: 0.75;">(was ${item.pcr1h ? item.pcr1h.toFixed(3) : '---'})</span></span>
                                        <span style="opacity: 0.5;">•</span>
                                        <span>Spot: <strong style="color: #f8fafc;">₹${item.spotCur ? item.spotCur.toLocaleString() : '---'}</strong></span>
                                    </div>
                                </div>
                            </div>

                            <div style="text-align: right;">
                                <div style="font-family:'JetBrains Mono',monospace; font-weight:800; font-size:0.85rem; color:${tagColor}; background:${tagBg}; padding:0.2rem 0.55rem; border-radius:6px; border:1px solid ${tagColor}50;">
                                    ${shortTf.toLowerCase()}: ${pcr1hDiffStr} <span style="font-size:0.68rem; opacity:0.85;">(${pcr1hPctStr})</span>
                                </div>
                                <div style="font-size: 0.65rem; color: ${tagColor}; font-weight: 700; margin-top: 0.15rem;">
                                    ${isBull ? '▲ PCR Expansion' : '▼ PCR Collapse'}
                                </div>
                            </div>
                        </div>
                    `;
                }

                const pcrDiffStr = (item.pcrDiff > 0 ? '+' : '') + item.pcrDiff.toFixed(4);
                const pcrPctStr = (item.pcrPct > 0 ? '+' : '') + item.pcrPct.toFixed(1) + '%';
                const spotDiffStr = (item.spotDiff > 0 ? '+' : '') + item.spotDiff.toFixed(2);
                const spotPctStr = (item.spotPct > 0 ? '+' : '') + item.spotPct.toFixed(2) + '%';
                const tagColor = isBull ? '#10b981' : '#ef4444';
                const tagBg = isBull ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)';

                return `
                    <div class="radar-row" onclick="App.switchView('pcr-analytics'); App.changePcrSymbol('${item.symbol}');"
                         style="display: flex; align-items: center; justify-content: space-between; background: rgba(15, 23, 42, 0.75); border: 1px solid rgba(255,255,255,0.06); border-radius: 8px; padding: 0.6rem 0.85rem; cursor: pointer; transition: all 0.18s;"
                         onmouseover="this.style.borderColor='${tagColor}80'; this.style.transform='translateX(${isBull ? '3px' : '-3px'})';"
                         onmouseout="this.style.borderColor='rgba(255,255,255,0.06)'; this.style.transform='none';">
                        
                        <div style="display: flex; align-items: center; gap: 0.6rem;">
                            <div style="width: 22px; height: 22px; border-radius: 50%; background: ${tagBg}; color: ${tagColor}; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 0.72rem;">
                                #${idx + 1}
                            </div>
                            <div>
                                <div style="font-weight: 700; color: #f8fafc; font-size: 0.88rem; display: flex; align-items: center; gap: 0.35rem; flex-wrap: wrap;">
                                    ${item.symbol}
                                    <span style="font-size: 0.58rem; padding: 0.1rem 0.35rem; border-radius: 3px; font-weight: 800; background: ${item.tagBg}; color: ${item.tagColor}; border: 1px solid ${item.tagColor}40;">
                                        ${item.tag}
                                    </span>
                                </div>
                                <div style="font-size: 0.7rem; color: var(--text-muted); display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap;">
                                    <span>PCR: <strong style="color: #38bdf8;">${item.pcrCur ? item.pcrCur.toFixed(3) : '---'}</strong> <span style="color: ${item.pcrDiff >= 0 ? '#10b981' : '#ef4444'}; font-weight:700;">(${pcrDiffStr} | ${pcrPctStr})</span></span>
                                    <span style="opacity: 0.5;">•</span>
                                    <span>Spot: <strong style="color: #f8fafc;">₹${item.spotCur ? item.spotCur.toLocaleString() : '---'}</strong> <span style="color: ${item.spotDiff >= 0 ? '#10b981' : '#ef4444'}; font-weight:700;">(${spotDiffStr} | ${spotPctStr})</span></span>
                                </div>
                            </div>
                        </div>

                        <div style="text-align: right;">
                            <div style="font-family:'JetBrains Mono',monospace; font-weight:800; font-size:0.85rem; color:${tagColor}; background:${tagBg}; padding:0.2rem 0.55rem; border-radius:6px; border:1px solid ${tagColor}50;">
                                ${item.powerScore}<span style="font-size:0.65rem; opacity:0.75;">/100</span>
                            </div>
                            <div style="font-size: 0.65rem; color: ${tagColor}; font-weight: 700; margin-top: 0.15rem;">
                                ${isBull ? '▲ Dual Acceleration' : '▼ Dual Collapse'}
                            </div>
                        </div>
                    </div>
                `;
            }).join('');
        };

        const is1hr = (this.radarMode === '1hr');

        container.innerHTML = `
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(310px, 1fr)); gap: 1rem;">
                <!-- Left: Bullish Leaders -->
                <div style="background: rgba(16, 185, 129, 0.05); border: 1px solid rgba(16, 185, 129, 0.2); border-radius: 10px; padding: 0.85rem 1rem;">
                    <div style="font-weight: 700; color: #10b981; font-size: 0.88rem; margin-bottom: 0.75rem; display: flex; align-items: center; justify-content: space-between;">
                        <span><i class="fas fa-arrow-trend-up"></i> ${is1hr ? `🟢 Top 5 Bullish ${tfLabel} Bias Leaders` : `🟢 Live Bullish Dual Surges (${tfLabel})`}</span>
                        <span style="font-size: 0.65rem; padding: 0.15rem 0.4rem; background: rgba(16, 185, 129, 0.15); border-radius: 4px; color: #10b981; font-weight:800;">${is1hr ? `MAX ${shortTf} PCR EXPANSION` : `${shortTf} DUAL MOMENTUM`}</span>
                    </div>
                    <div style="display: flex; flex-direction: column; gap: 0.5rem;">
                        ${renderRows(topBull, true)}
                    </div>
                </div>

                <!-- Right: Bearish Leaders -->
                <div style="background: rgba(239, 68, 68, 0.05); border: 1px solid rgba(239, 68, 68, 0.2); border-radius: 10px; padding: 0.85rem 1rem;">
                    <div style="font-weight: 700; color: #ef4444; font-size: 0.88rem; margin-bottom: 0.75rem; display: flex; align-items: center; justify-content: space-between;">
                        <span><i class="fas fa-arrow-trend-down"></i> ${is1hr ? `🔴 Top 5 Bearish ${tfLabel} Bias Leaders` : `🔴 Live Bearish Dual Crashes (${tfLabel})`}</span>
                        <span style="font-size: 0.65rem; padding: 0.15rem 0.4rem; background: rgba(239, 68, 68, 0.15); border-radius: 4px; color: #ef4444; font-weight:800;">${is1hr ? `MAX ${shortTf} PCR COLLAPSE` : `${shortTf} DUAL MOMENTUM`}</span>
                    </div>
                    <div style="display: flex; flex-direction: column; gap: 0.5rem;">
                        ${renderRows(topBear, false)}
                    </div>
                </div>
            </div>
        `;
    },

    // ===== FULL-SCREEN PCR ANALYTICS & OI TREND WORKSPACE =====
    statePcrMode: 'pcr',

    setPcrChartMode(mode) {
        // Map legacy 'chg_pcr' to 'pcr' (which displays both PCR line + Chg OI Bars)
        this.statePcrMode = (mode === 'chg_pcr' || !mode) ? 'pcr' : mode;
        const radios = document.querySelectorAll('input[name="pcr-mode-radio"]');
        radios.forEach(r => {
            r.checked = (r.value === this.statePcrMode || (r.value === 'pcr' && this.statePcrMode === 'chg_pcr'));
            if (r.parentElement) {
                r.parentElement.style.color = r.checked ? '#ffffff' : '#94a3b8';
            }
        });
        const sym = this.state.pcrAnalyticsSymbol || this.state.activeSymbol || 'NIFTY';
        this.renderPcrAnalyticsChartCanvas(sym);
    },

    changePcrSymbol(symbol) {
        if (!symbol) return;
        const cleanSym = symbol.replace('NIFTY 50', 'NIFTY').replace('NIFTY BANK', 'BANKNIFTY').toUpperCase();
        this.state.pcrAnalyticsSymbol = cleanSym;

        // Immediately update search input placeholder
        const input = document.getElementById('pcr-symbol-search');
        if (input) {
            input.value = '';
            input.placeholder = `Search symbol (${cleanSym})...`;
        }

        // Instantly show loading indicator in canvas and snapshot table
        const canvasContainer = document.getElementById('pcr-analytics-chart-canvas');
        if (canvasContainer) {
            canvasContainer.innerHTML = `<div style="text-align:center; padding: 4rem; color: #38bdf8; font-size: 0.9rem; font-weight: 700;"><i class="fas fa-spinner fa-spin"></i> Loading ${cleanSym} PCR Chart...</div>`;
        }
        const tableContainer = document.getElementById('pcr-snapshots-table-container');
        if (tableContainer) {
            tableContainer.innerHTML = `<div style="text-align:center; padding: 2rem; color: var(--text-muted); font-size: 0.85rem;"><i class="fas fa-spinner fa-spin"></i> Loading ${cleanSym} PCR intraday snapshots...</div>`;
        }

        this.renderPcrAnalyticsView(cleanSym);
    },

    async refreshPcrAnalytics() {
        const sym = (this.state.pcrAnalyticsSymbol || this.state.activeSymbol || 'NIFTY').replace('NIFTY 50', 'NIFTY').replace('NIFTY BANK', 'BANKNIFTY').toUpperCase();
        this._hasLoadedPostMarketData = false;
        if (window.nseApi) window.nseApi._rawStockCache = null;

        const btns = document.querySelectorAll('.btn-refresh, #pcr-analytics-refresh-btn, i.fa-sync-alt');
        btns.forEach(b => b.classList.add('fa-spin'));

        await this.fetchPcrSnapshotImmediate();
        await this.prefillIntradayPcrHistory(sym);
        this.renderPcrAnalyticsView(sym);

        setTimeout(() => {
            btns.forEach(b => b.classList.remove('fa-spin'));
        }, 600);
    },

    // ===== PCR SYMBOL AUTO-SUGGEST SEARCH ENGINE =====
    statePcrSuggestIdx: -1,

    getPcrSymbolList() {
        if (window.nseApi && Array.isArray(window.nseApi.fnoSymbols) && window.nseApi.fnoSymbols.length > 0) {
            return window.nseApi.fnoSymbols;
        }
        const growwMap = (window.nseApi && typeof window.nseApi.getGrowwMap === 'function') ? window.nseApi.getGrowwMap() : null;
        if (growwMap && Object.keys(growwMap).length > 0) {
            return Object.keys(growwMap).sort();
        }
        return ["360ONE", "ABB", "ABCAPITAL", "ADANIENSOL", "ADANIENT", "ADANIGREEN", "ADANIPORTS", "ADANIPOWER", "ALKEM", "AMBER", "AMBUJACEM", "ANGELONE", "APLAPOLLO", "APOLLOHOSP", "ASHOKLEY", "ASIANPAINT", "ASTRAL", "ATHERENERG", "AUBANK", "AUROPHARMA", "AXISBANK", "BAJAJ-AUTO", "BAJAJFINSV", "BAJAJHLDNG", "BAJFINANCE", "BANDHANBNK", "BANKBARODA", "BANKINDIA", "BANKNIFTY", "BDL", "BEL", "BHARATFORG", "BHARTIARTL", "BHEL", "BIOCON", "BLUESTARCO", "BOSCHLTD", "BPCL", "BRITANNIA", "BSE", "CAMS", "CANBK", "CDSL", "CGPOWER", "CHOLAFIN", "CIPLA", "COALINDIA", "COCHINSHIP", "COFORGE", "COLPAL", "CONCOR", "CROMPTON", "CUMMINSIND", "DABUR", "DELHIVERY", "DIVISLAB", "DIXON", "DLF", "DMART", "DRREDDY", "EICHERMOT", "ETERNAL", "FEDERALBNK", "FINNIFTY", "FORCEMOT", "FORTIS", "GAIL", "GLENMARK", "GMRAIRPORT", "GODFRYPHLP", "GODREJCP", "GODREJPROP", "GRASIM", "GVT&D", "HAL", "HAVELLS", "HCLTECH", "HDFCAMC", "HDFCBANK", "HDFCLIFE", "HEROMOTOCO", "HINDALCO", "HINDPETRO", "HINDUNILVR", "HINDZINC", "HYUNDAI", "ICICIBANK", "ICICIGI", "ICICIPRULI", "IDEA", "IDFCFIRSTB", "IEX", "INDHOTEL", "INDIANB", "INDIGO", "INDUSINDBK", "INDUSTOWER", "INFY", "INOXWIND", "IOC", "IREDA", "IRFC", "ITC", "JINDALSTEL", "JIOFIN", "JSWENERGY", "JSWSTEEL", "JUBLFOOD", "KALYANKJIL", "KAYNES", "KEI", "KFINTECH", "KOTAKBANK", "KPITTECH", "LAURUSLABS", "LICHSGFIN", "LICI", "LODHA", "LT", "LTF", "LTM", "LUPIN", "M&M", "MAHABANK", "MANAPPURAM", "MANKIND", "MARICO", "MARUTI", "MAXHEALTH", "MAZDOCK", "MCX", "MFSL", "MIDCPNIFTY", "MOTHERSON", "MOTILALOFS", "MPHASIS", "MUTHOOTFIN", "NAM-INDIA", "NATIONALUM", "NAUKRI", "NBCC", "NESTLEIND", "NHPC", "NIFTY", "NIFTYNXT50", "NMDC", "NTPC", "NYKAA", "OBEROIRLTY", "OFSS", "OIL", "ONGC", "PAGEIND", "PATANJALI", "PAYTM", "PERSISTENT", "PETRONET", "PFC", "PGEL", "PHOENIXLTD", "PIDILITIND", "PIIND", "PNB", "PNBHOUSING", "POLICYBZR", "POLYCAB", "POWERGRID", "POWERINDIA", "PREMIERENE", "PRESTIGE", "RADICO", "RBLBANK", "RECLTD", "RELIANCE", "RVNL", "SAGILITY", "SAIL", "SBICARD", "SBILIFE", "SBIN", "SHREECEM", "SHRIRAMFIN", "SIEMENS", "SOLARINDS", "SONACOMS", "SRF", "SUNPHARMA", "SUPREMEIND", "SUZLON", "SWIGGY", "TATACONSUM", "TATAELXSI", "TATAPOWER", "TATASTEEL", "TCS", "TECHM", "TIINDIA", "TITAN", "TMPV", "TORNTPHARM", "TRENT", "TVSMOTOR", "ULTRACEMCO", "UNIONBANK", "UNITDSPR", "UNOMINDA", "UPL", "VBL", "VEDL", "VMM", "VOLTAS", "WAAREEENER", "WIPRO", "YESBANK", "ZYDUSLIFE"];
    },

    findClosestPcrSymbol(query) {
        if (!query || typeof query !== 'string') return 'NIFTY';
        const q = query.trim().toUpperCase();
        if (!q) return 'NIFTY';

        const all = this.getPcrSymbolList();

        // 1. Exact match
        if (all.includes(q)) return q;

        // 2. Starts-with prefix match
        const prefix = all.find(s => s.startsWith(q));
        if (prefix) return prefix;

        // 3. Contains substring match
        const contains = all.find(s => s.includes(q));
        if (contains) return contains;

        // 4. Fallback to NIFTY
        return all[0] || 'NIFTY';
    },

    onPcrSearchFocus() {
        const input = document.getElementById('pcr-symbol-search');
        if (input) {
            this.renderPcrSearchSuggestions(input.value || '');
        }
    },

    onPcrSearchInput(val) {
        this.renderPcrSearchSuggestions(val);
    },

    renderPcrSearchSuggestions(query) {
        const popup = document.getElementById('pcr-symbol-suggestions');
        if (!popup) return;

        const q = (query || '').trim().toUpperCase();
        const all = this.getPcrSymbolList();
        const indices = ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY'];

        let matches = [];
        if (!q) {
            matches = all.slice(0, 15);
        } else {
            const prefixMatches = all.filter(s => s.startsWith(q));
            const containsMatches = all.filter(s => !s.startsWith(q) && s.includes(q));
            matches = [...prefixMatches, ...containsMatches].slice(0, 20);
        }

        if (matches.length === 0) {
            popup.style.display = 'none';
            return;
        }

        this.statePcrSuggestIdx = -1;

        popup.innerHTML = matches.map((sym, idx) => {
            const isIdx = indices.includes(sym);
            const label = sym === 'NIFTY' ? 'NIFTY 50' : sym;
            return `
                <div class="pcr-suggest-item" data-idx="${idx}" data-sym="${sym}"
                     onclick="App.selectPcrSearchSymbol('${sym}')"
                     style="padding: 0.55rem 0.85rem; display: flex; align-items: center; justify-content: space-between; cursor: pointer; border-bottom: 1px solid rgba(255,255,255,0.06); color: #f8fafc; font-weight: 600; font-size: 0.85rem; transition: background 0.15s;">
                    <span>${label}</span>
                    <span style="font-size: 0.65rem; padding: 0.1rem 0.4rem; border-radius: 4px; font-weight: 700; background: ${isIdx ? 'rgba(56, 189, 248, 0.2)' : 'rgba(148, 163, 184, 0.15)'}; color: ${isIdx ? '#38bdf8' : '#94a3b8'};">
                        ${isIdx ? 'INDEX' : 'STOCK'}
                    </span>
                </div>
            `;
        }).join('');

        popup.style.display = 'block';
    },

    onPcrSearchKeyDown(e) {
        const popup = document.getElementById('pcr-symbol-suggestions');
        const items = popup ? popup.querySelectorAll('.pcr-suggest-item') : [];
        const input = document.getElementById('pcr-symbol-search');
        if (!input) return;

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (items.length > 0) {
                this.statePcrSuggestIdx = (this.statePcrSuggestIdx + 1) % items.length;
                this.updatePcrSuggestHighlight(items);
            }
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (items.length > 0) {
                this.statePcrSuggestIdx = (this.statePcrSuggestIdx - 1 + items.length) % items.length;
                this.updatePcrSuggestHighlight(items);
            }
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (this.statePcrSuggestIdx >= 0 && items[this.statePcrSuggestIdx]) {
                const sym = items[this.statePcrSuggestIdx].getAttribute('data-sym');
                this.selectPcrSearchSymbol(sym);
            } else {
                const closest = this.findClosestPcrSymbol(input.value);
                this.selectPcrSearchSymbol(closest);
            }
        } else if (e.key === 'Escape') {
            if (popup) popup.style.display = 'none';
        }
    },

    updatePcrSuggestHighlight(items) {
        items.forEach((item, i) => {
            if (i === this.statePcrSuggestIdx) {
                item.style.background = 'rgba(56, 189, 248, 0.25)';
                item.style.color = '#ffffff';
                item.scrollIntoView({ block: 'nearest' });
            } else {
                item.style.background = 'transparent';
                item.style.color = '#f8fafc';
            }
        });
    },

    selectPcrSearchSymbol(symbol) {
        if (!symbol) return;
        const cleanSym = symbol.replace('NIFTY 50', 'NIFTY').replace('NIFTY BANK', 'BANKNIFTY').toUpperCase();
        const input = document.getElementById('pcr-symbol-search');
        if (input) {
            input.value = '';
            input.placeholder = `Search symbol (${cleanSym})...`;
        }

        const popup = document.getElementById('pcr-symbol-suggestions');
        if (popup) popup.style.display = 'none';

        this.changePcrSymbol(cleanSym);
    },

    async renderPcrAnalyticsView(symbolInput) {
        const rawSym = symbolInput || this.state.pcrAnalyticsSymbol || this.state.activeSymbol || 'NIFTY';
        const cleanSym = rawSym.replace('NIFTY 50', 'NIFTY').replace('NIFTY BANK', 'BANKNIFTY').toUpperCase();
        this.state.pcrAnalyticsSymbol = cleanSym;

        // Clear input value and set active symbol placeholder
        const input = document.getElementById('pcr-symbol-search');
        if (input) {
            input.value = '';
            input.placeholder = `Search symbol (${cleanSym})...`;
        }

        // Initialize Firebase Time Engine for live streaming
        this.initFirebaseTimeEngine(cleanSym);

        // Fetch live top PCR & Option Chain summary
        const topData = (window.nseApi && typeof window.nseApi.getTopPCR === 'function') ? await window.nseApi.getTopPCR(cleanSym) : null;

        // Race condition guard: exit if user switched symbols while fetching top PCR
        if (cleanSym !== this.state.pcrAnalyticsSymbol) return;

        const lotSize = topData?.lotSize || (window.nseApi && typeof window.nseApi._getLotSize === 'function' ? window.nseApi._getLotSize(cleanSym) : '--');
        // Force fresh load from Firebase if local cache has fewer than 20 ticks
        if (this.state.pcrHistory && this.state.pcrHistory[cleanSym] && this.state.pcrHistory[cleanSym].length < 20) {
            delete this.state.pcrHistory[cleanSym];
        }

        // Ensure intraday history is prefilled from Firebase
        await this.prefillIntradayPcrHistory(cleanSym);

        // Race condition guard: exit if user switched symbols while prefilling history
        if (cleanSym !== this.state.pcrAnalyticsSymbol) return;

        const currentHistory = this.state.pcrHistory[cleanSym] || [];
        const lastTick = currentHistory[currentHistory.length - 1];
        const spotPrice = (topData && topData.spot) ? topData.spot : (lastTick ? lastTick.spot : 0);

        let maxPain = '--';
        if (topData && topData.maxPain) {
            maxPain = '₹' + topData.maxPain.toLocaleString();
        } else if (spotPrice > 0) {
            let step = 100;
            if (cleanSym.includes('NIFTY') && !cleanSym.includes('BANK')) step = 50;
            if (cleanSym.includes('BANKNIFTY')) step = 100;
            if (cleanSym.includes('FINNIFTY')) step = 50;
            if (spotPrice < 500) step = 5;
            else if (spotPrice < 1500) step = 10;
            else if (spotPrice < 3000) step = 20;
            else if (spotPrice < 10000) step = 50;
            const estStrike = Math.round(spotPrice / step) * step;
            maxPain = '₹' + estStrike.toLocaleString();
        }
        const pcrVal = (topData && topData.pcr) ? topData.pcr.toFixed(4) : (lastTick && lastTick.value ? Number(lastTick.value).toFixed(4) : '--');

        // Calculate CHG IN OI PCR from latest snapshot delta
        let chgPcrVal = '--';
        let rawListForChg = [];
        if (this.state.pcrHistory && typeof this.state.pcrHistory === 'object' && !Array.isArray(this.state.pcrHistory)) {
            rawListForChg = this.state.pcrHistory[cleanSym] || [];
        }
        const cleanHistoryForChg = this.sanitize5MinPcrList(rawListForChg);
        if (cleanHistoryForChg && cleanHistoryForChg.length >= 2) {
            const latest = cleanHistoryForChg[cleanHistoryForChg.length - 1];
            const prev = cleanHistoryForChg[cleanHistoryForChg.length - 2];
            const diff = latest.value - prev.value;
            const sign = diff >= 0 ? '+' : '';
            chgPcrVal = `${sign}${diff.toFixed(4)}`;
        } else if (topData && topData.callOI > 0 && topData.putOI > 0) {
            chgPcrVal = (topData.putOI / topData.callOI).toFixed(4);
        }

        // Update Header Badges
        const elMaxPain = document.getElementById('pcr-m-maxpain');
        if (elMaxPain) elMaxPain.textContent = maxPain;

        const elLot = document.getElementById('pcr-m-lotsize');
        if (elLot) elLot.textContent = lotSize;

        const elPcr = document.getElementById('pcr-m-pcr');
        if (elPcr) elPcr.textContent = pcrVal;

        const elChgPcr = document.getElementById('pcr-m-chgpcr');
        if (elChgPcr) {
            elChgPcr.textContent = chgPcrVal;
            if (chgPcrVal.startsWith('+')) {
                elChgPcr.style.color = '#10b981';
            } else if (chgPcrVal.startsWith('-')) {
                elChgPcr.style.color = '#ef4444';
            } else {
                elChgPcr.style.color = '';
            }
        }

        // Record live PCR tick if valid
        if (topData && topData.pcr) {
            this.recordPcr(cleanSym, parseFloat(topData.pcr), parseFloat(topData.spot) || 0);
        }

        // Render full-screen chart canvas & snapshots table
        this.renderPcrAnalyticsChartCanvas(cleanSym);
        this.renderPcrSnapshotsTable(cleanSym);

        // Setup 15-second auto-refresh timer for PCR view
        if (this._pcrAutoRefreshTimer) clearInterval(this._pcrAutoRefreshTimer);
        this._pcrAutoRefreshTimer = setInterval(() => {
            if (this.state.activeView === 'pcr-analytics' && !this._stopPolling && this.state.pcrAnalyticsSymbol === cleanSym) {
                this.renderPcrAnalyticsView(cleanSym);
            }
        }, 15000);
    },

    renderPcrAnalyticsChartCanvas(targetSymbol) {
        const container = document.getElementById('pcr-analytics-chart-canvas');
        if (!container) return;

        const sym = (targetSymbol || this.state.pcrAnalyticsSymbol || this.state.activeSymbol || 'NIFTY').replace('NIFTY 50', 'NIFTY').replace('NIFTY BANK', 'BANKNIFTY').toUpperCase();

        // Strict guard: NEVER render if sym does not match the active pcrAnalyticsSymbol workspace
        if (this.state.pcrAnalyticsSymbol && sym !== this.state.pcrAnalyticsSymbol) return;

        let rawList = [];
        if (this.state.pcrHistory && typeof this.state.pcrHistory === 'object' && !Array.isArray(this.state.pcrHistory)) {
            rawList = this.state.pcrHistory[sym] || [];
        }

        let data = this.sanitize5MinPcrList(rawList);
        if (this._liveSnapshot && this._liveSnapshot[sym]) {
            const norm = this.normalizeSnapshotItem(this._liveSnapshot[sym]);
            if (norm && norm.curVal > 0) {
                const curVal = norm.curVal;
                const curSpot = norm.curSpot;
                const curTime = norm.curTime || Math.floor(Date.now() / 1000);
                const curTimeStr = norm.curTimeStr || this.getISTTimeString();
                const lastTickTime = data.length > 0 ? (data[data.length - 1].time || 0) : 0;
                if (curTime && curTime > lastTickTime) {
                    data = [...data, {
                        time: curTime,
                        timeStr: curTimeStr,
                        value: parseFloat(curVal),
                        spot: parseFloat(curSpot) || 0
                    }];
                }
            }
        }
        this.state.pcrHistory[sym] = data;

        if (!data || data.length < 1) {
            container.innerHTML = `
                <div style="color:var(--text-muted); font-size:0.92rem; text-align:center; padding-top:100px; display:flex; flex-direction:column; align-items:center; gap:0.75rem;">
                    <i class="fas fa-chart-line" style="font-size:2.2rem; color:var(--primary); opacity:0.8;"></i>
                    <div style="font-weight:700; color:#f8fafc;">No Intraday Snapshots Yet for ${sym}</div>
                    <div style="font-size:0.8rem; color:var(--text-muted); max-width:320px;">Intraday 5-minute ticks will automatically populate once market opens (09:15 - 15:30 IST).</div>
                    <button onclick="App.refreshPcrAnalytics()" class="btn" style="margin-top:0.5rem; background:rgba(56,189,248,0.15); color:#38bdf8; border:1px solid rgba(56,189,248,0.3); font-size:0.8rem; padding:0.4rem 1rem; border-radius:6px; cursor:pointer;">
                        <i class="fas fa-sync-alt"></i> Re-check Data
                    </button>
                </div>
            `;
            return;
        }

        const mode = this.statePcrMode || 'pcr';
        const showBars = (mode !== 'pcr_only');

        const dpr = window.devicePixelRatio || 1;
        const width = container.clientWidth || 800;
        const height = container.clientHeight || 480;
        container.innerHTML = `<canvas id="pcr-analytics-canvas" width="${Math.round(width * dpr)}" height="${Math.round(height * dpr)}" style="width:${width}px; height:${height}px; cursor:crosshair; touch-action:none"></canvas>`;
        const canvas = document.getElementById('pcr-analytics-canvas');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        ctx.scale(dpr, dpr);

        // Always use true PCR values for the line chart (never distort)
        const values = data.map(d => d.value);

        const rawMin = Math.min(...values);
        const rawMax = Math.max(...values);
        const padding = Math.max(0.03, (rawMax - rawMin) * 0.18);
        const minVal = Math.max(0.05, rawMin - padding);
        const maxVal = (rawMax === rawMin) ? (rawMax + 0.1) : (rawMax + padding);

        const spots = data.map(d => parseFloat(d.spot) || 0).filter(s => s > 0);
        const hasSpot = spots.length > 1;
        const spotMin = hasSpot ? Math.min(...spots) * 0.998 : 0;
        const spotMax = hasSpot ? Math.max(...spots) * 1.002 : 1;

        const isMobile = width < 600;
        const paddingLeft = isMobile ? 44 : 54;
        const paddingRight = isMobile ? (hasSpot ? 64 : 46) : (hasSpot ? 74 : 56);
        const paddingTop = isMobile ? 20 : 24;
        const paddingBottom = isMobile ? 42 : 44;
        const chartW = width - paddingLeft - paddingRight;
        const chartH = height - paddingTop - paddingBottom;

        // Pane calculations: Split into Main Line Chart (top) & Volume-Style Bar Graph (bottom)
        const mainH = showBars ? Math.round(chartH * 0.68) : chartH;
        const dividerY = showBars ? (paddingTop + mainH + 8) : 0;
        const barTop = showBars ? (dividerY + 12) : 0;
        const barBottom = showBars ? (paddingTop + chartH) : 0;
        const barH = showBars ? (barBottom - barTop) : 0;

        // Calculate snapshot-to-snapshot change in PCR (Volume / Δ)
        const changes = data.map((d, i) => (i > 0) ? (d.value - data[i - 1].value) : 0);
        const allAbsChg = changes.map(c => Math.abs(c));
        const maxAbsChg = Math.max(0.002, ...allAbsChg);
        const barMaxScale = maxAbsChg * 1.15;

        const pts = data.map((d, i) => {
            const val = values[i];
            const x = (data.length === 1) ? (paddingLeft + chartW / 2) : (paddingLeft + (i / (data.length - 1)) * chartW);
            const y = paddingTop + mainH * (1 - (val - minVal) / (maxVal - minVal || 1));
            const spotY = hasSpot ? paddingTop + mainH * (1 - ((parseFloat(d.spot) || 0) - spotMin) / ((spotMax - spotMin) || 1)) : 0;

            const chg = changes[i];
            const barMagnitude = Math.abs(chg);
            // Ensure every snapshot interval has at least a 3px visible bar
            const barHeight = showBars ? Math.max(3, (barMagnitude / barMaxScale) * (barH - 4)) : 0;
            const barY = barBottom - barHeight;
            const slotW = (data.length > 1) ? (chartW / (data.length - 1)) : 20;
            const barWidth = Math.max(3, Math.min(18, slotW * 0.68));
            const barX = x - barWidth / 2;

            return {
                x, y, spotY, val,
                pcrRaw: d.value,
                spot: parseFloat(d.spot) || 0,
                timeStr: d.timeStr || '--',
                chg,
                barHeight,
                barY,
                barX,
                barWidth
            };
        });

        let hoverIdx = null;

        const drawChart = () => {
            ctx.clearRect(0, 0, width, height);

            // 1. Gridlines & Y-Axes for Main Pane
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
            ctx.lineWidth = 1;
            ctx.fillStyle = 'rgba(148, 163, 184, 0.8)';
            ctx.font = isMobile ? '600 10px JetBrains Mono, monospace' : '600 11px JetBrains Mono, monospace';
            ctx.textAlign = 'right';

            const gridSteps = 5;
            for (let g = 0; g <= gridSteps; g++) {
                const ratio = g / gridSteps;
                const y = paddingTop + mainH * (1 - ratio);
                const val = (minVal + ratio * (maxVal - minVal)).toFixed(3);

                ctx.beginPath();
                ctx.moveTo(paddingLeft, y);
                ctx.lineTo(width - paddingRight, y);
                ctx.stroke();

                // Left Y-Axis: PCR Value (NiftyTrader Blue)
                ctx.fillStyle = '#38bdf8';
                ctx.fillText(val, paddingLeft - 5, y + 3);

                // Right Y-Axis: Spot Price (NiftyTrader Red)
                if (hasSpot) {
                    const spotVal = (spotMin + ratio * (spotMax - spotMin)).toFixed(1);
                    ctx.textAlign = 'left';
                    ctx.fillStyle = '#ef4444';
                    ctx.fillText('₹' + spotVal, width - paddingRight + 5, y + 3);
                    ctx.textAlign = 'right';
                }
            }

            // 2. Draw Spot Price Curve in Main Pane
            if (hasSpot && pts.length > 1) {
                ctx.beginPath();
                ctx.strokeStyle = '#ef4444';
                ctx.lineWidth = 2.2;
                ctx.moveTo(pts[0].x, pts[0].spotY);
                for (let i = 0; i < pts.length - 1; i++) {
                    const xc = (pts[i].x + pts[i + 1].x) / 2;
                    const yc = (pts[i].spotY + pts[i + 1].spotY) / 2;
                    ctx.quadraticCurveTo(pts[i].x, pts[i].spotY, xc, yc);
                }
                ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].spotY);
                ctx.stroke();
            }

            // 3. Draw PCR Translucent Soft Blue Gradient Fill
            const grad = ctx.createLinearGradient(0, paddingTop, 0, paddingTop + mainH);
            grad.addColorStop(0, 'rgba(56, 189, 248, 0.25)');
            grad.addColorStop(1, 'rgba(56, 189, 248, 0.01)');

            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 0; i < pts.length - 1; i++) {
                const xc = (pts[i].x + pts[i + 1].x) / 2;
                const yc = (pts[i].y + pts[i + 1].y) / 2;
                ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
            }
            ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
            ctx.lineTo(pts[pts.length - 1].x, paddingTop + mainH);
            ctx.lineTo(pts[0].x, paddingTop + mainH);
            ctx.closePath();
            ctx.fillStyle = grad;
            ctx.fill();

            // 4. Draw PCR Line (NiftyTrader Bright Blue)
            ctx.beginPath();
            ctx.lineWidth = 2.5;
            ctx.strokeStyle = '#38bdf8';
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 0; i < pts.length - 1; i++) {
                const xc = (pts[i].x + pts[i + 1].x) / 2;
                const yc = (pts[i].y + pts[i + 1].y) / 2;
                ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
            }
            ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
            ctx.stroke();

            // 5. Draw Volume-Style Change in OI PCR Bar Graph Sub-Pane
            if (showBars) {
                // Divider line between Main Chart and Bar Graph
                ctx.beginPath();
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
                ctx.lineWidth = 1;
                ctx.moveTo(paddingLeft, dividerY);
                ctx.lineTo(width - paddingRight, dividerY);
                ctx.stroke();

                // Pane Label
                ctx.font = isMobile ? '700 9px Inter, sans-serif' : '700 10px Inter, sans-serif';
                ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
                ctx.textAlign = 'left';
                ctx.fillText('CHG IN OI PCR (Δ)', paddingLeft, dividerY + 11);

                // Baseline line at bottom of bar pane
                ctx.beginPath();
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
                ctx.moveTo(paddingLeft, barBottom);
                ctx.lineTo(width - paddingRight, barBottom);
                ctx.stroke();

                // Scale indicator on left of bar pane
                ctx.textAlign = 'right';
                ctx.font = '600 9px JetBrains Mono, monospace';
                ctx.fillStyle = 'rgba(148, 163, 184, 0.6)';
                ctx.fillText('+' + barMaxScale.toFixed(3), paddingLeft - 5, barTop + 10);
                ctx.fillText('0.000', paddingLeft - 5, barBottom);

                // Render Vertical Volume-Style Bars
                pts.forEach((pt) => {
                    if (pt.barHeight <= 0) return;
                    const isFlat = Math.abs(pt.chg) < 0.0001;
                    const isBullish = pt.chg > 0.0001;
                    const barGrad = ctx.createLinearGradient(0, pt.barY, 0, barBottom);
                    if (isFlat) {
                        barGrad.addColorStop(0, 'rgba(148, 163, 184, 0.7)');
                        barGrad.addColorStop(1, 'rgba(148, 163, 184, 0.25)');
                        ctx.strokeStyle = 'rgba(148, 163, 184, 0.6)';
                    } else if (isBullish) {
                        barGrad.addColorStop(0, 'rgba(16, 185, 129, 0.95)');
                        barGrad.addColorStop(1, 'rgba(16, 185, 129, 0.35)');
                        ctx.strokeStyle = 'rgba(16, 185, 129, 0.8)';
                    } else {
                        barGrad.addColorStop(0, 'rgba(239, 68, 68, 0.95)');
                        barGrad.addColorStop(1, 'rgba(239, 68, 68, 0.35)');
                        ctx.strokeStyle = 'rgba(239, 68, 68, 0.8)';
                    }
                    ctx.fillStyle = barGrad;
                    ctx.beginPath();
                    if (typeof ctx.roundRect === 'function') {
                        ctx.roundRect(pt.barX, pt.barY, pt.barWidth, pt.barHeight, [3, 3, 0, 0]);
                    } else {
                        ctx.rect(pt.barX, pt.barY, pt.barWidth, pt.barHeight);
                    }
                    ctx.fill();
                    ctx.lineWidth = 1;
                    ctx.stroke();
                });
            }

            // 6. X-Axis Bottom Time Labels
            if (pts.length > 3) {
                ctx.font = isMobile ? '600 10px JetBrains Mono, monospace' : '600 11px JetBrains Mono, monospace';
                ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
                ctx.textAlign = 'center';

                const maxLabels = isMobile ? 3 : 5;
                const timeAxisY = (showBars ? barBottom : (paddingTop + mainH)) + 16;
                for (let k = 0; k <= maxLabels; k++) {
                    const pIdx = Math.min(pts.length - 1, Math.round((k / maxLabels) * (pts.length - 1)));
                    const pt = pts[pIdx];
                    if (pt && pt.timeStr) {
                        const cleanT = pt.timeStr.replace(/\s*(AM|PM)/i, '').trim();
                        ctx.fillText(cleanT, pt.x, timeAxisY);
                    }
                }
            }

            // 7. Bottom Legend
            ctx.font = isMobile ? 'bold 10px Inter, sans-serif' : 'bold 11px Inter, sans-serif';
            ctx.textAlign = 'center';

            if (showBars) {
                const spacing = isMobile ? 80 : 115;
                ctx.fillStyle = '#38bdf8';
                ctx.fillText('— PCR Trend', width / 2 - spacing, height - 8);
                if (hasSpot) {
                    ctx.fillStyle = '#ef4444';
                    ctx.fillText('— Spot Price', width / 2, height - 8);
                }
                ctx.fillStyle = '#10b981';
                ctx.fillText('▮ Chg OI PCR', width / 2 + spacing, height - 8);
            } else {
                ctx.fillStyle = '#38bdf8';
                ctx.fillText('— PCR Trend', width / 2 - (isMobile ? 45 : 65), height - 8);
                if (hasSpot) {
                    ctx.fillStyle = '#ef4444';
                    ctx.fillText('— Spot Price', width / 2 + (isMobile ? 45 : 65), height - 8);
                }
            }

            // 8. Interactive Crosshair & Floating Tooltip
            if (hoverIdx !== null && pts[hoverIdx]) {
                const hp = pts[hoverIdx];

                // Vertical Crosshair Line spanning across both panes
                ctx.beginPath();
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
                ctx.lineWidth = 1;
                ctx.setLineDash([3, 3]);
                ctx.moveTo(hp.x, paddingTop);
                ctx.lineTo(hp.x, showBars ? barBottom : (paddingTop + mainH));
                ctx.stroke();
                ctx.setLineDash([]);

                // PCR Dot
                ctx.beginPath();
                ctx.arc(hp.x, hp.y, 6, 0, Math.PI * 2);
                ctx.fillStyle = '#38bdf8';
                ctx.fill();
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 2;
                ctx.stroke();

                // Spot Dot
                if (hasSpot) {
                    ctx.beginPath();
                    ctx.arc(hp.x, hp.spotY, 5, 0, Math.PI * 2);
                    ctx.fillStyle = '#ef4444';
                    ctx.fill();
                    ctx.strokeStyle = '#ffffff';
                    ctx.lineWidth = 1.5;
                    ctx.stroke();
                }

                // Highlight hovered volume bar
                if (showBars && hp.barHeight > 0) {
                    ctx.strokeStyle = '#ffffff';
                    ctx.lineWidth = 1.5;
                    if (typeof ctx.roundRect === 'function') {
                        ctx.roundRect(hp.barX, hp.barY, hp.barWidth, hp.barHeight, [3, 3, 0, 0]);
                    } else {
                        ctx.strokeRect(hp.barX, hp.barY, hp.barWidth, hp.barHeight);
                    }
                }

                // Floating Tooltip Box
                const chgSign = hp.chg >= 0 ? '+' : '';
                const chgLabel = hp.chg > 0.0002 ? 'Bullish' : (hp.chg < -0.0002 ? 'Bearish' : 'Neutral');
                const chgText = showBars ? ` | Chg OI PCR: ${chgSign}${hp.chg.toFixed(4)} (${chgLabel})` : '';
                const tipText = `Time: ${hp.timeStr} | PCR: ${hp.pcrRaw.toFixed(4)}${hp.spot ? ` | Spot: ₹${hp.spot.toLocaleString()}` : ''}${chgText}`;

                ctx.font = '600 12px JetBrains Mono, monospace';
                const textW = ctx.measureText(tipText).width + 20;
                let tipX = hp.x - textW / 2;
                if (tipX < paddingLeft) tipX = paddingLeft;
                if (tipX + textW > width - paddingRight) tipX = width - paddingRight - textW;

                const tipY = paddingTop + 10;

                ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
                ctx.strokeStyle = hp.chg >= 0 ? 'rgba(56, 189, 248, 0.8)' : 'rgba(239, 68, 68, 0.8)';
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                if (typeof ctx.roundRect === 'function') ctx.roundRect(tipX, tipY, textW, 28, 6);
                else ctx.rect(tipX, tipY, textW, 28);
                ctx.fill();
                ctx.stroke();

                ctx.fillStyle = '#f8fafc';
                ctx.textAlign = 'left';
                ctx.fillText(tipText, tipX + 10, tipY + 18);
            }
        };

        const updateHover = (e) => {
            const rect = canvas.getBoundingClientRect();
            const clientX = e.clientX || (e.touches && e.touches[0] && e.touches[0].clientX);
            if (!clientX) return;
            const mouseX = clientX - rect.left;
            if (mouseX >= paddingLeft && mouseX <= width - paddingRight) {
                const ratio = (mouseX - paddingLeft) / chartW;
                hoverIdx = Math.min(pts.length - 1, Math.max(0, Math.round(ratio * (pts.length - 1))));
            } else {
                hoverIdx = null;
            }
            drawChart();
        };

        canvas.onmousemove = updateHover;
        canvas.ontouchmove = updateHover;
        drawChart();
    },

    renderPcrSnapshotsTable(targetSymbol) {
        const container = document.getElementById('pcr-snapshots-table-container');
        if (!container) return;

        const sym = (targetSymbol || this.state.pcrAnalyticsSymbol || this.state.activeSymbol || 'NIFTY').replace('NIFTY 50', 'NIFTY').replace('NIFTY BANK', 'BANKNIFTY').toUpperCase();

        // Strict guard: NEVER render if sym does not match the active pcrAnalyticsSymbol workspace
        if (this.state.pcrAnalyticsSymbol && sym !== this.state.pcrAnalyticsSymbol) return;

        let rawList = [];
        if (this.state.pcrHistory && typeof this.state.pcrHistory === 'object' && !Array.isArray(this.state.pcrHistory)) {
            rawList = this.state.pcrHistory[sym] || [];
        }

        let data = this.sanitize5MinPcrList(rawList);
        if (!data || data.length === 0) {
            container.innerHTML = `
                <div style="text-align:center; padding: 2.5rem 1rem; color: var(--text-muted); font-size: 0.85rem; background: rgba(15, 23, 42, 0.4); border-radius: 12px; border: 1px dashed rgba(255,255,255,0.08); margin-top: 1rem;">
                    <i class="fas fa-chart-bar" style="font-size: 1.5rem; opacity: 0.5; margin-bottom: 0.5rem; display: block;"></i>
                    No intraday snapshot history recorded yet for ${sym}.
                </div>
            `;
            return;
        }

        // Calculate snapshot-to-snapshot changes (reverse order so newest is at the top)
        const reversed = [...data].reverse();

        let html = `
            <div class="card pcr-snapshots-card" style="margin-top: 1.2rem; border-radius: 12px; background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(255,255,255,0.08); padding: 1rem 1.25rem;">
                <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom: 0.85rem; flex-wrap: wrap; gap: 0.5rem;">
                    <div style="font-weight: 700; color: #f8fafc; font-size: 0.95rem; display: flex; align-items: center; gap: 0.5rem;">
                        <i class="fas fa-list-ol" style="color:var(--primary);"></i>
                        Intraday PCR Snapshots History (${sym})
                        <span style="font-size:0.75rem; font-weight:600; color:var(--text-muted); padding:0.15rem 0.5rem; background:rgba(255,255,255,0.06); border-radius:4px;">${data.length} snapshots</span>
                    </div>
                    <div style="font-size: 0.75rem; color: var(--text-muted);">
                        <i class="fas fa-arrow-up" style="color:#10b981;"></i> Increasing PCR = Bullish | <i class="fas fa-arrow-down" style="color:#ef4444;"></i> Decreasing PCR = Bearish
                    </div>
                </div>

                <div class="table-responsive" style="max-height: 380px; overflow-y: auto;">
                    <table class="table pcr-snapshot-table" style="width:100%; border-collapse:collapse; font-size: 0.82rem;">
                        <thead>
                            <tr style="border-bottom: 1px solid rgba(255,255,255,0.12); color: var(--text-muted); text-align: left; position: sticky; top: 0; background: rgba(15, 23, 42, 0.95); z-index: 2;">
                                <th style="padding: 0.6rem 0.75rem;">Time</th>
                                <th style="padding: 0.6rem 0.75rem; text-align: right;">PCR Value</th>
                                <th style="padding: 0.6rem 0.75rem; text-align: center;">PCR Shift (Trend)</th>
                                <th style="padding: 0.6rem 0.75rem; text-align: right;">Spot Price</th>
                                <th style="padding: 0.6rem 0.75rem; text-align: center;">Spot Shift ($\Delta$)</th>
                                <th style="padding: 0.6rem 0.75rem; text-align: center;">Market Bias</th>
                            </tr>
                        </thead>
                        <tbody>
        `;

        for (let i = 0; i < reversed.length; i++) {
            const cur = reversed[i];
            const prev = (i < reversed.length - 1) ? reversed[i + 1] : null;

            const pcrVal = cur.value;
            const pcrDiff = prev ? (pcrVal - prev.value) : 0;

            const spotVal = cur.spot || 0;
            const prevSpot = prev ? (prev.spot || 0) : 0;
            const spotDiff = (spotVal && prevSpot) ? (spotVal - prevSpot) : 0;

            let pcrBadge = '= Stable';
            let pcrColor = '#94a3b8';

            if (pcrDiff > 0.0005) {
                pcrBadge = `▲ +${pcrDiff.toFixed(4)} (Increasing)`;
                pcrColor = '#10b981';
            } else if (pcrDiff < -0.0005) {
                pcrBadge = `▼ ${pcrDiff.toFixed(4)} (Decreasing)`;
                pcrColor = '#ef4444';
            }

            let spotTrendColor = '#94a3b8';
            let spotBadge = '0.00';
            if (spotDiff > 0.05) {
                spotTrendColor = '#10b981';
                spotBadge = `▲ +${spotDiff.toFixed(1)}`;
            } else if (spotDiff < -0.05) {
                spotTrendColor = '#ef4444';
                spotBadge = `▼ ${spotDiff.toFixed(1)}`;
            }

            let biasLabel = 'NEUTRAL';
            let biasColor = '#94a3b8';
            let biasBg = 'rgba(148, 163, 184, 0.15)';

            if (pcrDiff > 0.0002) {
                biasLabel = 'BULLISH';
                biasColor = '#10b981';
                biasBg = 'rgba(16, 185, 129, 0.15)';
            } else if (pcrDiff < -0.0002) {
                biasLabel = 'BEARISH';
                biasColor = '#ef4444';
                biasBg = 'rgba(239, 68, 68, 0.15)';
            } else {
                biasLabel = 'NEUTRAL';
                biasColor = '#94a3b8';
                biasBg = 'rgba(148, 163, 184, 0.15)';
            }

            html += `
                <tr style="border-bottom: 1px solid rgba(255,255,255,0.05); transition: background 0.15s;" onmouseover="this.style.background='rgba(255,255,255,0.04)'" onmouseout="this.style.background='transparent'">
                    <td style="padding: 0.55rem 0.75rem; font-family: 'JetBrains Mono', monospace; font-weight: 600; color: #f8fafc;">
                        ${cur.timeStr || '--'}
                    </td>
                    <td style="padding: 0.55rem 0.75rem; text-align: right; font-family: 'JetBrains Mono', monospace; font-weight: 700; color: #38bdf8; font-size: 0.88rem;">
                        ${pcrVal.toFixed(4)}
                    </td>
                    <td style="padding: 0.55rem 0.75rem; text-align: center; font-family: 'JetBrains Mono', monospace; font-weight: 700; color: ${pcrColor}; font-size: 0.82rem;">
                        ${pcrBadge}
                    </td>
                    <td style="padding: 0.55rem 0.75rem; text-align: right; font-family: 'JetBrains Mono', monospace; font-weight: 600; color: #f8fafc;">
                        ${spotVal ? '₹' + spotVal.toLocaleString() : '---'}
                    </td>
                    <td style="padding: 0.55rem 0.75rem; text-align: center; font-family: 'JetBrains Mono', monospace; font-weight: 600; color: ${spotTrendColor}; font-size: 0.82rem;">
                        ${spotBadge}
                    </td>
                    <td style="padding: 0.55rem 0.75rem; text-align: center;">
                        <span style="display:inline-block; font-size:0.68rem; font-weight:700; padding:0.18rem 0.5rem; border-radius:4px; background:${biasBg}; color:${biasColor}; border: 1px solid ${biasColor}40;">
                            ${biasLabel}
                        </span>
                    </td>
                </tr>
            `;
        }

        html += `
                        </tbody>
                    </table>
                </div>
            </div>
        `;

        // Preserve user's scroll position before re-rendering HTML
        const existingScrollEl = container.querySelector('.table-responsive');
        const savedScrollTop = existingScrollEl ? existingScrollEl.scrollTop : 0;

        container.innerHTML = html;

        if (savedScrollTop > 0) {
            const newScrollEl = container.querySelector('.table-responsive');
            if (newScrollEl) {
                newScrollEl.scrollTop = savedScrollTop;
            }
        }
    },

    async shareTradeSignal(symbol, type, strike, price, margin, roi) {
        const text = `📊 *DESTRADE PRO SIGNAL*\n` +
            `🔹 *Script:* ${symbol} ${type} ${strike}\n` +
            `💰 *Option LTP:* ₹${price}\n` +
            `🛡️ *Required Margin:* ₹${Number(margin).toLocaleString()}\n` +
            `📈 *Est. Yield (ROI):* ${roi}%\n\n` +
            `⚡ *Sent via Destrade Pro Trading Terminal*`;

        if (navigator.share) {
            try {
                await navigator.share({
                    title: `Destrade Signal: ${symbol} ${strike} ${type}`,
                    text: text
                });
                return;
            } catch (err) {
                // Fallback to clipboard if user cancels share modal
            }
        }

        // Clipboard fallback
        try {
            await navigator.clipboard.writeText(text);
            alert('Trade Signal copied to clipboard!\n\n' + text);
        } catch (e) {
            alert(text);
        }
    },

    // Global Trade Details & Hedging Modal
    switchTradeModalTab(mode) {
        const modal = document.getElementById('destrade-basket-modal');
        if (!modal) return;
        modal.querySelectorAll('.trade-modal-tab-btn').forEach(btn => {
            if (btn.dataset.tab === mode) {
                btn.style.background = 'var(--primary)';
                btn.style.color = '#fff';
                btn.style.borderColor = 'var(--primary)';
            } else {
                btn.style.background = 'rgba(255,255,255,0.06)';
                btn.style.color = 'var(--text-muted)';
                btn.style.borderColor = 'rgba(255,255,255,0.1)';
            }
        });
        const nakedSec = document.getElementById('trade-modal-naked-sec');
        const hedgeSec = document.getElementById('trade-modal-hedge-sec');
        if (nakedSec) nakedSec.style.display = mode === 'naked' ? 'block' : 'none';
        if (hedgeSec) hedgeSec.style.display = mode === 'hedge' ? 'block' : 'none';
    },

    async fetchLiveMarginForCard(symbol, strike, type, lotSize, expiry, hedgeStrike, sellPremium, hedgePremium, btnEl, spot = 0) {
        if (btnEl) {
            btnEl.disabled = true;
            btnEl.innerHTML = '<i class="fas fa-sync fa-spin"></i> Fetching...';
        }
        const liveMargin = await this.calculateMargin(spot || 0, strike, sellPremium, type, false, lotSize, expiry, symbol, 'zerodha_live', hedgeStrike, hedgePremium);
        if (liveMargin && liveMargin.total > 0) {
            if (this.state.scannerCache && this.state.scannerCache.sell) {
                const target = this.state.scannerCache.sell.find(s => s.symbol === symbol && s.strike === strike && s.type === type);
                if (target) {
                    target.margin = liveMargin;
                    target.nakedMargin = liveMargin.total;
                    target.hedgedMargin = liveMargin.hedgedMargin || liveMargin.total;
                    target.marginSaved = liveMargin.marginSaved || 0;
                    target.marginSavedPercent = liveMargin.marginSavedPercent || 0;
                    target.lotSize = liveMargin.lotSize || target.lotSize;
                    target.grossPremium = target.premium * target.lotSize;
                    target.netCredit = liveMargin.premiumReceivable;
                    target.nakedRoi = target.nakedMargin > 0 ? (target.grossPremium / target.nakedMargin) * 100 : 0;
                    target.hedgedRoi = target.hedgedMargin > 0 ? (target.netCredit / target.hedgedMargin) * 100 : 0;
                    target.roi = target.nakedRoi;
                    target.isLiveZerodha = true;
                }
            }
            this._renderScannerResults(this.state.scannerCache?.sell || [], this.state.scannerCache?.buy || []);
        } else {
            if (btnEl) {
                btnEl.disabled = false;
                btnEl.innerHTML = '<i class="fas fa-exclamation-triangle"></i> Retry';
            }
        }
    },

    openTradeDetailsModal(symbol, type, strike, hedgeStrike, sellPremium, hedgePremium, lotSize, nakedMargin, basketMargin, grossPremium, netCredit, nakedRoi, hedgedRoi, expiry) {
        let modal = document.getElementById('destrade-basket-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'destrade-basket-modal';
            modal.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.85); z-index:10000; display:flex; align-items:center; justify-content:center; padding:1rem; backdrop-filter:blur(8px);';
            document.body.appendChild(modal);
        }

        const hasHedge = Boolean(hedgeStrike && hedgeStrike > 0);
        const strategy = type === 'CE' ? 'Bear Call Spread' : 'Bull Put Spread';
        const netPremium = Math.max(0.05, sellPremium - (hedgePremium || 0));
        const marginSaved = Math.max(0, nakedMargin - basketMargin);
        const marginSavedPercent = nakedMargin > 0 ? Math.round((marginSaved / nakedMargin) * 100) : 0;

        modal.innerHTML = `
            <div class="glass card" style="max-width:540px; width:100%; border:1px solid rgba(255,255,255,0.15); border-radius:14px; padding:1.5rem; box-shadow:0 24px 48px rgba(0,0,0,0.7); position:relative; background:#111827; max-height:90vh; overflow-y:auto">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1.25rem; border-bottom:1px solid rgba(255,255,255,0.08); padding-bottom:0.75rem">
                    <div>
                        <h3 style="margin:0; font-size:1.15rem; color:var(--text-bright); display:flex; align-items:center; gap:0.5rem">
                            <i class="fas fa-chart-line" style="color:var(--primary)"></i> ${symbol} Trade Opportunity
                        </h3>
                        <div style="font-size:0.8rem; color:var(--text-muted); margin-top:3px">${symbol} • ${expiry || 'Current Expiry'} • High Available Premium</div>
                    </div>
                    <button onclick="document.getElementById('destrade-basket-modal').style.display='none'" style="background:transparent; border:none; color:var(--text-muted); font-size:1.5rem; cursor:pointer; padding:0 0.5rem; line-height:1">&times;</button>
                </div>

                <!-- Navigation Tabs: Option Contract (Naked) vs Hedged Basket -->
                <div style="display:flex; gap:0.5rem; margin-bottom:1.25rem; background:rgba(0,0,0,0.3); padding:4px; border-radius:8px; border:1px solid rgba(255,255,255,0.08)">
                    <button class="trade-modal-tab-btn" data-tab="naked" onclick="App.switchTradeModalTab('naked')" style="flex:1; padding:0.5rem 0.75rem; border-radius:6px; font-size:0.8rem; font-weight:700; cursor:pointer; border:1px solid var(--primary); background:var(--primary); color:#fff; transition:all 0.2s">
                        <i class="fas fa-coins"></i> High Premium (Naked)
                    </button>
                    <button class="trade-modal-tab-btn" data-tab="hedge" onclick="App.switchTradeModalTab('hedge')" style="flex:1; padding:0.5rem 0.75rem; border-radius:6px; font-size:0.8rem; font-weight:700; cursor:pointer; border:1px solid rgba(255,255,255,0.1); background:rgba(255,255,255,0.06); color:var(--text-muted); transition:all 0.2s">
                        <i class="fas fa-shield-alt"></i> Hedged Basket ${hasHedge ? `<span style="font-size:0.68rem; color:#10b981; margin-left:4px">(-${marginSavedPercent}%)</span>` : '(Optional)'}
                    </button>
                </div>

                <!-- TAB 1: NAKED HIGH-PREMIUM CONTRACT -->
                <div id="trade-modal-naked-sec" style="display:block">
                    <div style="background:rgba(239,68,68,0.06); border:1px solid rgba(239,68,68,0.25); border-radius:8px; padding:0.9rem 1rem; display:flex; justify-content:space-between; align-items:center; margin-bottom:1.25rem">
                        <div>
                            <div style="display:flex; align-items:center; gap:6px; margin-bottom:2px">
                                <span class="tag ${type === 'CE' ? 'tag-bearish' : 'tag-bullish'}" style="font-weight:bold; font-size:0.7rem; padding:2px 8px">SELL ${type}</span>
                                <b style="color:var(--text-bright); font-size:1.05rem">${symbol} ${strike} ${type}</b>
                            </div>
                            <div style="font-size:0.75rem; color:var(--text-muted)">Quantity: ${lotSize} • Product: Normal / MIS</div>
                        </div>
                        <div style="text-align:right">
                            <div class="mono" style="font-weight:700; color:#ef4444; font-size:1.15rem">₹${Number(sellPremium).toFixed(2)}</div>
                            <div style="font-size:0.75rem; color:var(--text-muted)">LTP / share</div>
                        </div>
                    </div>

                    <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:0.9rem 1rem; margin-bottom:1.25rem">
                        <div style="display:flex; justify-content:space-between; margin-bottom:0.4rem; font-size:0.85rem">
                            <span style="color:var(--text-muted)">Total Cash Premium Received:</span>
                            <b class="mono" style="color:var(--up); font-size:1rem">₹${Number(grossPremium).toLocaleString()}</b>
                        </div>
                        <div style="display:flex; justify-content:space-between; margin-bottom:0.2rem; font-size:0.85rem">
                            <span style="color:var(--text-muted)">Total Margin Required:</span>
                            <b class="mono" id="trade-modal-naked-margin" style="color:var(--text-bright); font-size:1.05rem">₹${Number(nakedMargin).toLocaleString()}</b>
                        </div>
                        <div id="trade-modal-naked-breakdown" style="font-size:0.75rem; color:var(--text-muted); text-align:right; margin-bottom:0.2rem">
                        </div>
                        <div id="trade-modal-naked-badge" style="font-size:0.75rem; color:var(--text-muted); text-align:right; margin-bottom:0.4rem">
                            <i class="fas fa-info-circle"></i> Total Margin (SPAN + Exposure)
                        </div>
                        <div style="display:flex; justify-content:space-between; font-size:0.85rem; border-top:1px solid rgba(255,255,255,0.05); padding-top:0.4rem; margin-top:0.4rem">
                            <span style="color:var(--text-muted)">Naked Yield / ROI (on Total Margin):</span>
                            <b class="mono" id="trade-modal-naked-roi" style="color:var(--primary); font-size:1rem">+${nakedRoi}%</b>
                        </div>
                    </div>

                    <div style="display:flex; gap:0.75rem; justify-content:flex-end">
                        <button class="btn" id="btn-copy-naked" onclick="App.copyNakedOrderText('${symbol}', '${type}', ${strike}, ${sellPremium}, ${lotSize}, ${nakedMargin}, ${grossPremium}, '${nakedRoi}', '${expiry}')" style="background:var(--primary); color:#fff; padding:0.65rem 1.25rem; font-size:0.85rem; border-radius:6px; font-weight:600">
                            <i class="fas fa-copy"></i> Copy Naked Sell Order
                        </button>
                        <button class="btn" onclick="document.getElementById('destrade-basket-modal').style.display='none'" style="background:rgba(255,255,255,0.1); color:var(--text-bright); padding:0.65rem 1rem; font-size:0.85rem; border-radius:6px">
                            Close
                        </button>
                    </div>
                </div>

                <!-- TAB 2: HEDGED BASKET -->
                <div id="trade-modal-hedge-sec" style="display:none">
                    ${hasHedge ? `
                        <div style="background:rgba(234,179,8,0.1); border:1px solid rgba(234,179,8,0.3); border-radius:8px; padding:0.75rem 1rem; margin-bottom:1.25rem; font-size:0.75rem; color:#facc15; display:flex; gap:0.6rem; align-items:flex-start">
                            <i class="fas fa-exclamation-triangle" style="margin-top:2px; font-size:0.9rem"></i>
                            <div>
                                <b>Execution Order:</b> ALWAYS execute <b>Leg 1 (BUY FIRST)</b> to release margin on your broker (Zerodha / Groww / Angel One), then execute <b>Leg 2 (SELL SECOND)</b>.
                            </div>
                        </div>

                        <div style="display:flex; flex-direction:column; gap:0.75rem; margin-bottom:1.25rem">
                            <div style="background:rgba(16,185,129,0.06); border:1px solid rgba(16,185,129,0.25); border-radius:8px; padding:0.85rem 1rem; display:flex; justify-content:space-between; align-items:center">
                                <div>
                                    <div style="display:flex; align-items:center; gap:6px; margin-bottom:2px">
                                        <span class="tag" style="background:#10b981; color:#000; font-weight:bold; font-size:0.65rem; padding:1px 6px">1. BUY FIRST (HEDGE)</span>
                                        <b style="color:var(--text-bright); font-size:0.95rem">${symbol} ${hedgeStrike} ${type}</b>
                                    </div>
                                    <div style="font-size:0.75rem; color:var(--text-muted)">Quantity: ${lotSize} • Product: Normal / MIS</div>
                                </div>
                                <div style="text-align:right">
                                    <div class="mono" style="font-weight:700; color:#10b981; font-size:1rem">₹${Number(hedgePremium).toFixed(2)}</div>
                                    <div style="font-size:0.7rem; color:var(--text-muted)">Cost: ₹${Math.round(hedgePremium * lotSize).toLocaleString()}</div>
                                </div>
                            </div>

                            <div style="background:rgba(239,68,68,0.06); border:1px solid rgba(239,68,68,0.25); border-radius:8px; padding:0.85rem 1rem; display:flex; justify-content:space-between; align-items:center">
                                <div>
                                    <div style="display:flex; align-items:center; gap:6px; margin-bottom:2px">
                                        <span class="tag" style="background:#ef4444; color:#fff; font-weight:bold; font-size:0.65rem; padding:1px 6px">2. SELL SECOND (MAIN)</span>
                                        <b style="color:var(--text-bright); font-size:0.95rem">${symbol} ${strike} ${type}</b>
                                    </div>
                                    <div style="font-size:0.75rem; color:var(--text-muted)">Quantity: ${lotSize} • Product: Normal / MIS</div>
                                </div>
                                <div style="text-align:right">
                                    <div class="mono" style="font-weight:700; color:#ef4444; font-size:1rem">₹${Number(sellPremium).toFixed(2)}</div>
                                    <div style="font-size:0.7rem; color:var(--text-muted)">Rec: ₹${Math.round(sellPremium * lotSize).toLocaleString()}</div>
                                </div>
                            </div>
                        </div>

                        <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:0.9rem 1rem; margin-bottom:1.25rem">
                            <div style="display:flex; justify-content:space-between; margin-bottom:0.4rem; font-size:0.85rem">
                                <span style="color:var(--text-muted)">Net Cash Premium Received:</span>
                                <b class="mono" style="color:var(--up); font-size:0.95rem">₹${netPremium.toFixed(2)} (₹${Number(netCredit).toLocaleString()})</b>
                            </div>
                            <div style="display:flex; justify-content:space-between; margin-bottom:0.2rem; font-size:0.85rem">
                                <span style="color:var(--text-muted)">Hedged Total Margin Required:</span>
                                <b class="mono" id="basket-capital-val" style="color:var(--text-bright); font-size:1.05rem">₹${Number(basketMargin).toLocaleString()}</b>
                            </div>
                            <div id="basket-breakdown" style="font-size:0.75rem; color:var(--text-muted); text-align:right; margin-bottom:0.2rem">
                            </div>
                            <div id="basket-live-badge" style="font-size:0.75rem; color:var(--text-muted); text-align:right; margin-bottom:0.4rem">
                                <i class="fas fa-shield-alt" style="color:var(--primary)"></i> Zerodha SPAN Model (Total Margin)
                            </div>
                            <div style="display:flex; justify-content:space-between; margin-bottom:0.4rem; font-size:0.8rem">
                                <span style="color:var(--text-muted)">Capital Saved vs Naked:</span>
                                <span id="basket-save-val" style="color:#10b981; font-weight:600">Save ${marginSavedPercent}% (₹${Number(marginSaved).toLocaleString()})</span>
                            </div>
                            <div style="display:flex; justify-content:space-between; font-size:0.85rem; border-top:1px solid rgba(255,255,255,0.05); padding-top:0.4rem; margin-top:0.4rem">
                                <span style="color:var(--text-muted)">Est. Hedged ROI:</span>
                                <b class="mono" id="basket-roi-val" style="color:var(--primary); font-size:1rem">+${hedgedRoi}%</b>
                            </div>
                        </div>

                        <div style="display:flex; gap:0.75rem; justify-content:flex-end">
                            <button class="btn" id="btn-copy-basket" onclick="App.copyBasketText('${symbol}', '${type}', ${strike}, ${hedgeStrike}, ${sellPremium}, ${hedgePremium}, ${lotSize}, ${basketMargin}, ${netCredit}, '${hedgedRoi}', '${expiry}')" style="background:#10b981; color:#000; padding:0.65rem 1.25rem; font-size:0.85rem; border-radius:6px; font-weight:700">
                                <i class="fas fa-copy"></i> Copy Hedged Basket Order
                            </button>
                            <button class="btn" onclick="document.getElementById('destrade-basket-modal').style.display='none'" style="background:rgba(255,255,255,0.1); color:var(--text-bright); padding:0.65rem 1rem; font-size:0.85rem; border-radius:6px">
                                Close
                            </button>
                        </div>
                    ` : `
                        <div style="padding:2rem; text-align:center; color:var(--text-muted)">
                            <i class="fas fa-info-circle" style="font-size:2rem; margin-bottom:0.75rem; color:var(--primary)"></i>
                            <p style="font-size:0.9rem">No suitable OTM hedge leg found for this script. Execute as a Naked Sell or adjust OTM range.</p>
                            <button class="btn" onclick="App.switchTradeModalTab('naked')" style="background:var(--primary); color:#fff; padding:0.5rem 1rem; border-radius:6px; font-size:0.85rem; margin-top:1rem">
                                View High Premium Naked Order
                            </button>
                        </div>
                    `}
                </div>
            </div>
        `;
        modal.style.display = 'flex';

        // Dynamically fetch and verify live Zerodha SPAN in real time (both hedge and naked legs)
        if (window.nseApi && window.nseApi.fetchZerodhaSpanMargin) {
            const nakedReqEl = document.getElementById('trade-modal-naked-margin');
            const nakedBadgeEl = document.getElementById('trade-modal-naked-badge');
            const nakedRoiEl = document.getElementById('trade-modal-naked-roi');
            const copyNakedBtn = document.getElementById('btn-copy-naked');

            const hedgedReqEl = document.getElementById('basket-capital-val');
            const hedgeBadgeEl = document.getElementById('basket-live-badge');
            const hedgeSaveEl = document.getElementById('basket-save-val');
            const hedgeRoiEl = document.getElementById('basket-roi-val');
            const copyBasketBtn = document.getElementById('btn-copy-basket');

            if (nakedBadgeEl) {
                nakedBadgeEl.innerHTML = `<span style="color:var(--text-muted)"><i class="fas fa-sync fa-spin"></i> Fetching live Zerodha SPAN...</span>`;
            }

            const hedgePromise = hasHedge ? window.nseApi.fetchZerodhaSpanMargin(symbol, strike, type, lotSize, expiry, hedgeStrike) : Promise.resolve(null);
            const nakedPromise = window.nseApi.fetchZerodhaSpanMargin(symbol, strike, type, lotSize, expiry, null);

            Promise.all([hedgePromise, nakedPromise]).then(([liveHedge, liveNaked]) => {
                let actualNakedMargin = nakedMargin;
                if (liveNaked && liveNaked.total > 0) {
                    actualNakedMargin = liveNaked.total;
                    const liveNakedRoi = grossPremium > 0 ? ((grossPremium / actualNakedMargin) * 100).toFixed(1) : nakedRoi;
                    if (nakedReqEl) nakedReqEl.textContent = `₹${Math.round(actualNakedMargin).toLocaleString()}`;
                    if (nakedRoiEl) nakedRoiEl.textContent = `+${liveNakedRoi}%`;
                    const breakdownEl = document.getElementById('trade-modal-naked-breakdown');
                    if (breakdownEl) breakdownEl.innerHTML = `SPAN: <b>₹${Math.round(liveNaked.span).toLocaleString()}</b> + Exp: <b>₹${Math.round(liveNaked.exposure).toLocaleString()}</b>`;
                    if (nakedBadgeEl) {
                        nakedBadgeEl.innerHTML = `<span style="color:#10b981; font-weight:600"><i class="fas fa-check-circle"></i> Official Zerodha SPAN (Total Margin)</span>`;
                    }
                    if (copyNakedBtn) {
                        copyNakedBtn.onclick = () => App.copyNakedOrderText(symbol, type, strike, sellPremium, lotSize, Math.round(actualNakedMargin), grossPremium, liveNakedRoi, expiry);
                    }
                }

                if (liveHedge && liveHedge.total > 0) {
                    const hedgedTotal = liveHedge.total;
                    const liveSaved = Math.max(0, actualNakedMargin - hedgedTotal);
                    const liveSavedPct = actualNakedMargin > 0 ? Math.round((liveSaved / actualNakedMargin) * 100) : 0;
                    const liveHedgedRoi = netCredit > 0 ? ((netCredit / hedgedTotal) * 100).toFixed(1) : hedgedRoi;

                    if (hedgedReqEl) hedgedReqEl.textContent = `₹${Math.round(hedgedTotal).toLocaleString()}`;
                    const hBreakdownEl = document.getElementById('basket-breakdown');
                    if (hBreakdownEl) hBreakdownEl.innerHTML = `SPAN: <b>₹${Math.round(liveHedge.span).toLocaleString()}</b> + Exp: <b>₹${Math.round(liveHedge.exposure).toLocaleString()}</b>`;
                    if (hedgeBadgeEl) {
                        hedgeBadgeEl.innerHTML = `<span style="color:#10b981; font-weight:600"><i class="fas fa-check-circle"></i> Official Zerodha SPAN (Hedged Total Margin)</span>`;
                    }
                    if (hedgeSaveEl) {
                        hedgeSaveEl.textContent = `Save ${liveSavedPct}% (₹${Math.round(liveSaved).toLocaleString()})`;
                    }
                    if (hedgeRoiEl) {
                        hedgeRoiEl.textContent = `+${liveHedgedRoi}%`;
                    }
                    if (copyBasketBtn) {
                        copyBasketBtn.onclick = () => App.copyBasketText(symbol, type, strike, hedgeStrike, sellPremium, hedgePremium, lotSize, Math.round(hedgedTotal), netCredit, liveHedgedRoi, expiry);
                    }
                }
            }).catch(() => { });
        }
    },

    openBasketModal(symbol, type, strike, hedgeStrike, sellPremium, hedgePremium, lotSize, basketMargin, nakedMargin, netCredit, roi, expiry) {
        const grossPremium = Math.round(sellPremium * lotSize);
        const nakedRoi = nakedMargin > 0 ? ((grossPremium / nakedMargin) * 100).toFixed(1) : roi;
        return this.openTradeDetailsModal(symbol, type, strike, hedgeStrike, sellPremium, hedgePremium, lotSize, nakedMargin, basketMargin, grossPremium, netCredit, nakedRoi, roi, expiry);
    },

    async copyNakedOrderText(symbol, type, strike, sellPremium, lotSize, nakedMargin, grossPremium, nakedRoi, expiry) {
        const text = `NAKED SELL ORDER: ${symbol} (${expiry || 'Current'})
` +
            `ACTION: SELL ${symbol} ${strike} ${type}
` +
            `QUANTITY: ${lotSize}
` +
            `LTP: ₹${sellPremium}
` +
            `Gross Premium Received: ₹${Number(grossPremium).toLocaleString()}
` +
            `Required Margin: ₹${Number(nakedMargin).toLocaleString()} (+${nakedRoi}% ROI)`;

        try {
            await navigator.clipboard.writeText(text);
            alert('✅ Naked Sell Order copied to clipboard!\n\n' + text);
        } catch (e) {
            prompt('Copy Naked Order:', text);
        }
    },

    async copyBasketText(symbol, type, strike, hedgeStrike, sellPremium, hedgePremium, lotSize, basketMargin, netCredit, roi, expiry) {
        const text = `BASKET ORDER: ${symbol} (${expiry || 'Current'})
` +
            `LEG 1: BUY ${symbol} ${hedgeStrike} ${type} | Qty: ${lotSize} | LTP: ₹${hedgePremium}
` +
            `LEG 2: SELL ${symbol} ${strike} ${type} | Qty: ${lotSize} | LTP: ₹${sellPremium}
` +
            `Net Credit: ₹${Number(netCredit).toLocaleString()} (+${roi}% ROI)
` +
            `Hedged Margin: ₹${Number(basketMargin).toLocaleString()}
` +
            `*Tip: Execute Leg 1 (BUY) first to release margin on broker.*`;

        try {
            await navigator.clipboard.writeText(text);
            alert('✅ 2-Leg Basket Order copied to clipboard!\n\n' + text);
        } catch (e) {
            prompt('Copy Basket:', text);
        }
    },

    async shareTradeRecommendationSignal(symbol, type, strike, hedgeStrike, sellPremium, hedgePremium, lotSize, nakedMargin, basketMargin, grossPremium, netCredit, nakedRoi, hedgedRoi, expiry) {
        let text = `🎯 HIGH PREMIUM OPTION TRADE: ${symbol} (${expiry || 'Current'})

` +
            `CONTRACT: SELL ${symbol} ${strike} ${type} @ ₹${sellPremium}
` +
            `• Gross Premium Available: ₹${Number(grossPremium).toLocaleString()} (Qty: ${lotSize})
` +
            `• Required Margin (Naked): ₹${Number(nakedMargin).toLocaleString()} (+${nakedRoi}% ROI)

`;

        if (hedgeStrike && hedgeStrike > 0) {
            const savedPct = nakedMargin > 0 ? Math.round(((nakedMargin - basketMargin) / nakedMargin) * 100) : 0;
            text += `🛡️ HEDGE OPTION (IF REQUIRED - SAVE MARGIN):
` +
                `• Leg 1 (Buy First): BUY ${symbol} ${hedgeStrike} ${type} @ ₹${hedgePremium}
` +
                `• Leg 2 (Sell Second): SELL ${symbol} ${strike} ${type} @ ₹${sellPremium}
` +
                `• Hedged Margin: ₹${Number(basketMargin).toLocaleString()} (Save ${savedPct}%)
` +
                `• Net Cash Credit: ₹${Number(netCredit).toLocaleString()} (+${hedgedRoi}% ROI)

`;
        }
        text += `Scanned via Destrade Terminal`;

        if (navigator.share) {
            try {
                await navigator.share({ title: `${symbol} Trade Recommendation`, text });
                return;
            } catch (e) { }
        }
        try {
            await navigator.clipboard.writeText(text);
            alert('✅ Trade recommendation copied to clipboard!\n\n' + text);
        } catch (e) {
            prompt('Copy Signal:', text);
        }
    },

    async shareHedgedBasketSignal(symbol, type, strike, hedgeStrike, sellPremium, hedgePremium, lotSize, basketMargin, nakedMargin, netCredit, roi, expiry) {
        const grossPremium = Math.round(sellPremium * lotSize);
        const nakedRoi = nakedMargin > 0 ? ((grossPremium / nakedMargin) * 100).toFixed(1) : roi;
        return this.shareTradeRecommendationSignal(symbol, type, strike, hedgeStrike, sellPremium, hedgePremium, lotSize, nakedMargin, basketMargin, grossPremium, netCredit, nakedRoi, roi, expiry);
    },

    // ===== OI CLOCK & RECOMMENDATIONS =====
    async renderOIClock() {
        const symbol = this.state.activeSymbol || 'NIFTY';
        const cleanSym = symbol.replace('NIFTY 50', 'NIFTY');

        const view = document.getElementById('view-oi-clock');
        if (!view) return;

        view.innerHTML = `
            <div class="view-header">
                <div class="view-title"><i class="fas fa-clock"></i> Options Intelligence</div>
                <button class="back-btn" onclick="App.switchView('dashboard')"><i class="fas fa-arrow-left"></i> Back</button>
            </div>
            <div class="mode-tabs glass" style="margin-bottom: 1.5rem; display: flex; padding: 0.25rem; border-radius: 10px; width: fit-content; gap: 0.25rem; flex-wrap: wrap;">
                <button class="mode-tab ${this.state.oiMode === 'clock' || !this.state.oiMode ? 'active' : ''}" data-mode="clock" onclick="App.switchOIMode('clock')">Symbol OI Gauge</button>
                <button class="mode-tab ${this.state.oiMode === 'recommendation' ? 'active' : ''}" data-mode="recommendation" onclick="App.switchOIMode('recommendation')">Global Trade Recommendations</button>
                <button class="mode-tab ${this.state.oiMode === 'arbitrage' ? 'active' : ''}" data-mode="arbitrage" onclick="App.switchOIMode('arbitrage')"><i class="fas fa-coins" style="color:#f59e0b"></i> ATM Liquidity Arbitrage</button>
            </div>
            <div id="oi-main-content">
                <div class="skeleton-loader" style="height: 400px;"></div>
            </div>
        `;

        this.switchOIMode(this.state.oiMode || 'clock', true);
    },

    // ===== MARKET DISCOVERY VIEW =====
    async renderDiscovery() {
        const view = document.getElementById('view-discovery');
        if (!view) return;
        let c = document.getElementById('discovery-content');
        if (!c) {
            c = document.createElement('div');
            c.id = 'discovery-content';
            view.appendChild(c);
        }

        if (!this.state.discoveryMode) this.state.discoveryMode = 'screener';
        if (!this.state.screenerSubTab) this.state.screenerSubTab = 'longBuildup';
        if (!this.state.oiFilter) this.state.oiFilter = 'ALL';

        document.querySelectorAll('#view-discovery .mode-tab').forEach(b => {
            b.classList.toggle('active', b.dataset.mode === this.state.discoveryMode);
        });

        c.innerHTML = '<div class="skeleton-loader" style="height: 350px; border-radius:12px;"></div>';

        const data = await window.nseApi.getScreenerData().catch(() => null);

        if (this.state.discoveryMode === 'screener') {
            this.renderScreenerView(c, data);
        } else {
            this.renderOIInterpretationView(c, data);
        }
    },

    switchOIInterpretationFilter(filter) {
        this.state.oiFilter = filter;
        this.renderDiscovery();
    },

    filterOIInterpretationSearch(val) {
        this.state.oiSearch = val.toUpperCase().trim();
        const container = document.getElementById('oi-interpretation-table-body');
        if (container) {
            this.renderOIInterpretationRows(container, this.state.screenerDataCache);
        }
    },

    renderOIInterpretationView(container, data) {
        this.state.screenerDataCache = data;
        const activeFilter = this.state.oiFilter || 'ALL';
        const searchQ = this.state.oiSearch || '';

        container.innerHTML = `
            <div class="card glass" style="padding: 1.25rem; margin-bottom: 1.5rem;">
                <div class="movers-tabs" style="display:flex; gap:0.4rem; flex-wrap:wrap; margin-bottom:1rem;">
                    <button class="${activeFilter === 'ALL' ? 'active' : ''}" onclick="App.switchOIInterpretationFilter('ALL')">ALL</button>
                    <button class="${activeFilter === 'Long Buildup' ? 'active' : ''}" onclick="App.switchOIInterpretationFilter('Long Buildup')">Long</button>
                    <button class="${activeFilter === 'Short Buildup' ? 'active' : ''}" onclick="App.switchOIInterpretationFilter('Short Buildup')">Short</button>
                    <button class="${activeFilter === 'Short Covering' ? 'active' : ''}" onclick="App.switchOIInterpretationFilter('Short Covering')">Short Covering</button>
                    <button class="${activeFilter === 'Long Unwinding' ? 'active' : ''}" onclick="App.switchOIInterpretationFilter('Long Unwinding')">Long Unwinding</button>
                </div>

                <div style="position:relative; margin-bottom:1rem;">
                    <input type="text" placeholder="Search Symbol (e.g. RELIANCE, TCS)..." value="${searchQ}" oninput="App.filterOIInterpretationSearch(this.value)" style="width:100%; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); color:var(--text-bright); padding:0.65rem 1rem; border-radius:8px; font-size:0.85rem; outline:none;">
                </div>

                <div style="overflow-x:auto;">
                    <table style="width:100%; border-collapse:collapse; text-align:left; font-size:0.85rem;">
                        <thead>
                            <tr style="border-bottom:1px solid rgba(255,255,255,0.1); color:var(--text-muted);">
                                <th style="padding:0.75rem">Symbol</th>
                                <th style="padding:0.75rem; text-align:right">Price</th>
                                <th style="padding:0.75rem; text-align:right">Price Chg %</th>
                                <th style="padding:0.75rem; text-align:right">Traded Vol</th>
                                <th style="padding:0.75rem; text-align:center">Buildup Tag</th>
                            </tr>
                        </thead>
                        <tbody id="oi-interpretation-table-body">
                        </tbody>
                    </table>
                </div>
            </div>
        `;

        this.renderOIInterpretationRows(document.getElementById('oi-interpretation-table-body'), data);
    },

    renderOIInterpretationRows(tbody, data) {
        if (!tbody) return;
        const allStocks = data?.all || [];
        const activeFilter = this.state.oiFilter || 'ALL';
        const searchQ = this.state.oiSearch || '';

        let filtered = allStocks;
        if (activeFilter !== 'ALL') {
            filtered = filtered.filter(s => s.tag === activeFilter);
        }
        if (searchQ) {
            filtered = filtered.filter(s => s.symbol.toUpperCase().includes(searchQ));
        }

        if (filtered.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="5" style="text-align:center; padding:2.5rem; color:var(--text-muted);">
                        No stocks matching "${activeFilter}" criteria.
                    </td>
                </tr>
            `;
            return;
        }

        tbody.innerHTML = filtered.slice(0, 40).map(s => {
            const tagStyle = s.tag === 'Long Buildup' ? 'tag-bullish' :
                s.tag === 'Short Buildup' ? 'tag-bearish' :
                    s.tag === 'Short Covering' ? 'tag-bullish' :
                        s.tag === 'Long Unwinding' ? 'tag-bearish' : 'tag-neutral';
            return `
                <tr style="border-bottom:1px solid rgba(255,255,255,0.03); cursor:pointer;" onclick="App.showSymbolOverview('${s.symbol}')">
                    <td style="padding:0.75rem; font-weight:700; color:var(--text-bright)">${s.symbol}</td>
                    <td style="padding:0.75rem; text-align:right; font-family:var(--font-mono)">₹${(s.price || 0).toLocaleString()}</td>
                    <td style="padding:0.75rem; text-align:right; font-family:var(--font-mono)" class="${s.pChange >= 0 ? 'up' : 'down'}">
                        ${s.pChange >= 0 ? '+' : ''}${(s.pChange || 0).toFixed(2)}%
                    </td>
                    <td style="padding:0.75rem; text-align:right; font-family:var(--font-mono); color:var(--text-muted)">
                        ${(s.volume || 0).toLocaleString()}
                    </td>
                    <td style="padding:0.75rem; text-align:center">
                        <span class="tag ${tagStyle}">${s.tag}</span>
                    </td>
                </tr>
            `;
        }).join('');
    },

    showScriptManager() {
        const modal = document.getElementById('script-manager-modal');
        if (modal) modal.classList.add('active');
    },

    closeScriptManager() {
        const modal = document.getElementById('script-manager-modal');
        if (modal) modal.classList.remove('active');
    },

    switchDiscoveryMode(mode) {
        this.state.discoveryMode = mode;
        this.renderDiscovery();
    },

    switchScreenerSubTab(tab) {
        this.state.screenerSubTab = tab;
        this.renderDiscovery();
    },

    renderScreenerView(container, data) {
        const activeTab = this.state.screenerSubTab || 'longBuildup';
        const longB = data?.longBuildup || [];
        const shortB = data?.shortBuildup || [];
        const surges = data?.priceSurges || data?.all || [];
        const vols = data?.volShockers || [];

        let currentList = [];
        if (activeTab === 'longBuildup') currentList = longB.length > 0 ? longB : surges.filter(s => s.pChange > 0);
        else if (activeTab === 'shortBuildup') currentList = shortB.length > 0 ? shortB : surges.filter(s => s.pChange < 0);
        else if (activeTab === 'surges') currentList = surges;
        else if (activeTab === 'volume') currentList = vols;

        container.innerHTML = `
            <div class="card glass" style="padding: 1.25rem; margin-bottom: 1.5rem;">
                <div class="movers-tabs" style="display:flex; gap:0.5rem; flex-wrap:wrap; margin-bottom:1.25rem;">
                    <button class="${activeTab === 'longBuildup' ? 'active' : ''}" onclick="App.switchScreenerSubTab('longBuildup')">
                        🔥 Long Buildup (${longB.length || surges.filter(s => s.pChange > 0).length})
                    </button>
                    <button class="${activeTab === 'shortBuildup' ? 'active' : ''}" onclick="App.switchScreenerSubTab('shortBuildup')">
                        ❄️ Short Buildup (${shortB.length || surges.filter(s => s.pChange < 0).length})
                    </button>
                    <button class="${activeTab === 'surges' ? 'active' : ''}" onclick="App.switchScreenerSubTab('surges')">
                        🚀 Price Surges (${surges.length})
                    </button>
                    <button class="${activeTab === 'volume' ? 'active' : ''}" onclick="App.switchScreenerSubTab('volume')">
                        ⚡ Vol Shockers (${vols.length})
                    </button>
                </div>

                ${currentList.length === 0 ? `
                    <div style="text-align:center; padding:3rem 1rem; color:var(--text-muted);">
                        <i class="fas fa-search" style="font-size:2rem; margin-bottom:1rem; opacity:0.5;"></i>
                        <p>No matching stocks found for this buildup criteria in real-time stream.</p>
                    </div>
                ` : `
                    <div style="overflow-x:auto;">
                        <table style="width:100%; border-collapse:collapse; text-align:left; font-size:0.85rem;">
                            <thead>
                                <tr style="border-bottom:1px solid rgba(255,255,255,0.1); color:var(--text-muted);">
                                    <th style="padding:0.75rem">Symbol</th>
                                    <th style="padding:0.75rem; text-align:right">Price</th>
                                    <th style="padding:0.75rem; text-align:right">Price Chg %</th>
                                    <th style="padding:0.75rem; text-align:right">Traded Vol</th>
                                    <th style="padding:0.75rem; text-align:center">Signal Tag</th>
                                    <th style="padding:0.75rem; text-align:center">Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${currentList.slice(0, 25).map(s => `
                                    <tr style="border-bottom:1px solid rgba(255,255,255,0.03); cursor:pointer;" onclick="App.showSymbolOverview('${s.symbol}')">
                                        <td style="padding:0.75rem; font-weight:700; color:var(--text-bright)">${s.symbol}</td>
                                        <td style="padding:0.75rem; text-align:right; font-family:var(--font-mono)">₹${(s.price || 0).toLocaleString()}</td>
                                        <td style="padding:0.75rem; text-align:right; font-family:var(--font-mono)" class="${s.pChange >= 0 ? 'up' : 'down'}">
                                            ${s.pChange >= 0 ? '+' : ''}${(s.pChange || 0).toFixed(2)}%
                                        </td>
                                        <td style="padding:0.75rem; text-align:right; font-family:var(--font-mono); color:var(--text-muted)">
                                            ${(s.volume || 0).toLocaleString()}
                                        </td>
                                        <td style="padding:0.75rem; text-align:center">
                                            <span class="tag ${s.pChange >= 0 ? 'tag-bullish' : 'tag-bearish'}">
                                                ${s.tag || (s.pChange >= 0 ? 'Long Buildup' : 'Short Buildup')}
                                            </span>
                                        </td>
                                        <td style="padding:0.75rem; text-align:center" onclick="event.stopPropagation();">
                                            <button class="chart-action-btn" onclick="App.showSymbolOverview('${s.symbol}')" style="padding:0.3rem 0.6rem; font-size:0.75rem">
                                                View
                                            </button>
                                        </td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    </div>
                `}
            </div>
        `;
    },

    switchOIMode(mode, force = false) {
        if (this.state.oiMode === mode && !force) return;
        this.state.oiMode = mode;

        document.querySelectorAll('#view-oi-clock .mode-tab').forEach(t => t.classList.remove('active'));
        const tab = document.querySelector(`#view-oi-clock .mode-tab[data-mode="${mode}"]`);
        if (tab) tab.classList.add('active');

        const content = document.getElementById('oi-main-content');
        if (!content) return;

        if (mode === 'clock') {
            const sym = this.state.activeSymbol || 'NIFTY';
            content.innerHTML = `
                <div style="display:flex; justify-content:center; align-items:center; flex-direction:column; gap:1rem;">
                    <div class="card glass" id="oi-gauge-standalone-container" style="padding: 2.5rem; min-height: 400px; width: 100%; display: flex; flex-direction: column; align-items: center; text-align:center">
                        <div class="skeleton-loader" style="width:100%; height:300px"></div>
                    </div>
                </div>
            `;
            this._renderOIGauge('oi-gauge-standalone-container', sym);
        } else if (mode === 'recommendation') {
            this.renderTradeRecommendations(content);
        } else if (mode === 'arbitrage') {
            this.renderLiquidityArbitrage(content);
        }
    },

    async calculateMargin(spot, strike, premium, type, isIndex, lotSize, expiryDate = '', symbol = '', model = 'zerodha_live', hedgeStrike = null, hedgePremium = 0) {
        if (!symbol || !window.nseApi || !window.nseApi.fetchZerodhaSpanMargin) return null;

        const liveMargin = await window.nseApi.fetchZerodhaSpanMargin(symbol, strike, type, lotSize, expiryDate, hedgeStrike, spot, hedgePremium);
        if (!liveMargin || typeof liveMargin.total !== 'number' || liveMargin.total <= 0) {
            return null;
        }

        const actualLot = liveMargin.lotSize || lotSize;
        let actualNakedMargin = liveMargin.nakedMargin || liveMargin.total;
        let nakedSpanVal = liveMargin.span;
        let nakedExpVal = liveMargin.exposure;

        if (hedgeStrike && !liveMargin.nakedMargin) {
            const liveNaked = await window.nseApi.fetchZerodhaSpanMargin(symbol, strike, type, actualLot, expiryDate, null, spot, 0);
            if (liveNaked && liveNaked.total > 0) {
                actualNakedMargin = liveNaked.total;
                nakedSpanVal = liveNaked.span;
                nakedExpVal = liveNaked.exposure;
            }
        }

        const netPremium = Math.max(0.05, premium - (hedgePremium || 0));
        const netCredit = netPremium * actualLot;
        const marginSaved = hedgeStrike ? Math.max(0, actualNakedMargin - (liveMargin.hedgedMargin || liveMargin.total)) : 0;
        const marginSavedPercent = (hedgeStrike && actualNakedMargin > 0) ? Math.round((marginSaved / actualNakedMargin) * 100) : 0;

        return {
            span: nakedSpanVal,
            exposure: nakedExpVal,
            total: actualNakedMargin,
            nakedMargin: actualNakedMargin,
            nakedSpan: nakedSpanVal,
            nakedExposure: nakedExpVal,
            hedgedMargin: liveMargin.hedgedMargin || liveMargin.total,
            hedgedSpan: liveMargin.hedgedSpan !== undefined ? liveMargin.hedgedSpan : liveMargin.span,
            hedgedExposure: liveMargin.hedgedExposure !== undefined ? liveMargin.hedgedExposure : liveMargin.exposure,
            marginSaved: marginSaved,
            marginSavedPercent: marginSavedPercent,
            premiumReceivable: netCredit,
            grossPremium: premium * actualLot,
            hedgeCost: (hedgePremium || 0) * actualLot,
            lotSize: actualLot,
            scrip: liveMargin.scrip,
            exchange: liveMargin.exchange,
            modelName: (liveMargin && liveMargin.modelName) ? liveMargin.modelName : 'Official Zerodha SPAN',
            isLiveZerodha: true
        };
    },

    openTradeDetailsModal(symbol, type, strike, hedgeStrike, sellPremium, hedgePremium, lotSize, nakedMargin, basketMargin, grossPremium, netCredit, nakedRoi, hedgedRoi, expiry) {
        let modal = document.getElementById('destrade-basket-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'destrade-basket-modal';
            modal.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.85); z-index:10000; display:flex; align-items:center; justify-content:center; padding:1rem; backdrop-filter:blur(8px);';
            document.body.appendChild(modal);
        }

        const hasHedge = Boolean(hedgeStrike && hedgeStrike > 0);
        const strategy = type === 'CE' ? 'Bear Call Spread' : 'Bull Put Spread';
        const netPremium = Math.max(0.05, sellPremium - (hedgePremium || 0));
        const marginSaved = Math.max(0, nakedMargin - basketMargin);
        const marginSavedPercent = nakedMargin > 0 ? Math.round((marginSaved / nakedMargin) * 100) : 0;

        modal.innerHTML = `
            <div class="glass card" style="max-width:540px; width:100%; border:1px solid rgba(255,255,255,0.15); border-radius:14px; padding:1.5rem; box-shadow:0 24px 48px rgba(0,0,0,0.7); position:relative; background:#111827; max-height:90vh; overflow-y:auto">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1.25rem; border-bottom:1px solid rgba(255,255,255,0.08); padding-bottom:0.75rem">
                    <div>
                        <h3 style="margin:0; font-size:1.15rem; color:var(--text-bright); display:flex; align-items:center; gap:0.5rem">
                            <i class="fas fa-chart-line" style="color:var(--primary)"></i> ${symbol} Trade Opportunity
                        </h3>
                        <div style="font-size:0.8rem; color:var(--text-muted); margin-top:3px">${symbol} • ${expiry || 'Current Expiry'} • High Available Premium</div>
                    </div>
                    <button onclick="document.getElementById('destrade-basket-modal').style.display='none'" style="background:transparent; border:none; color:var(--text-muted); font-size:1.5rem; cursor:pointer; padding:0 0.5rem; line-height:1">&times;</button>
                </div>

                <!-- Navigation Tabs: Option Contract (Naked) vs Hedged Basket -->
                <div style="display:flex; gap:0.5rem; margin-bottom:1.25rem; background:rgba(0,0,0,0.3); padding:4px; border-radius:8px; border:1px solid rgba(255,255,255,0.08)">
                    <button class="trade-modal-tab-btn" data-tab="naked" onclick="App.switchTradeModalTab('naked')" style="flex:1; padding:0.5rem 0.75rem; border-radius:6px; font-size:0.8rem; font-weight:700; cursor:pointer; border:1px solid var(--primary); background:var(--primary); color:#fff; transition:all 0.2s">
                        <i class="fas fa-coins"></i> High Premium (Naked)
                    </button>
                    <button class="trade-modal-tab-btn" data-tab="hedge" onclick="App.switchTradeModalTab('hedge')" style="flex:1; padding:0.5rem 0.75rem; border-radius:6px; font-size:0.8rem; font-weight:700; cursor:pointer; border:1px solid rgba(255,255,255,0.1); background:rgba(255,255,255,0.06); color:var(--text-muted); transition:all 0.2s">
                        <i class="fas fa-shield-alt"></i> Hedged Basket ${hasHedge ? `<span style="font-size:0.68rem; color:#10b981; margin-left:4px">(-${marginSavedPercent}%)</span>` : '(Optional)'}
                    </button>
                </div>

                <!-- TAB 1: NAKED HIGH-PREMIUM CONTRACT -->
                <div id="trade-modal-naked-sec" style="display:block">
                    <div style="background:rgba(239,68,68,0.06); border:1px solid rgba(239,68,68,0.25); border-radius:8px; padding:0.9rem 1rem; display:flex; justify-content:space-between; align-items:center; margin-bottom:1.25rem">
                        <div>
                            <div style="display:flex; align-items:center; gap:6px; margin-bottom:2px">
                                <span class="tag ${type === 'CE' ? 'tag-bearish' : 'tag-bullish'}" style="font-weight:bold; font-size:0.7rem; padding:2px 8px">SELL ${type}</span>
                                <b style="color:var(--text-bright); font-size:1.05rem">${symbol} ${strike} ${type}</b>
                            </div>
                            <div style="font-size:0.75rem; color:var(--text-muted)">Quantity: ${lotSize} • Product: Normal / MIS</div>
                        </div>
                        <div style="text-align:right">
                            <div class="mono" style="font-weight:700; color:#ef4444; font-size:1.15rem">₹${Number(sellPremium).toFixed(2)}</div>
                            <div style="font-size:0.75rem; color:var(--text-muted)">LTP / share</div>
                        </div>
                    </div>

                    <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:0.9rem 1rem; margin-bottom:1.25rem">
                        <div style="display:flex; justify-content:space-between; margin-bottom:0.4rem; font-size:0.85rem">
                            <span style="color:var(--text-muted)">Total Cash Premium Received:</span>
                            <b class="mono" style="color:var(--up); font-size:1rem">₹${Number(grossPremium).toLocaleString()}</b>
                        </div>
                        <div style="display:flex; justify-content:space-between; margin-bottom:0.2rem; font-size:0.85rem">
                            <span style="color:var(--text-muted)">Total Margin Required:</span>
                            <b class="mono" id="trade-modal-naked-margin" style="color:var(--text-bright); font-size:1.05rem">₹${Number(nakedMargin).toLocaleString()}</b>
                        </div>
                        <div id="trade-modal-naked-breakdown" style="font-size:0.75rem; color:var(--text-muted); text-align:right; margin-bottom:0.2rem">
                        </div>
                        <div id="trade-modal-naked-badge" style="font-size:0.75rem; color:var(--text-muted); text-align:right; margin-bottom:0.4rem">
                            <i class="fas fa-info-circle"></i> Total Margin (SPAN + Exposure)
                        </div>
                        <div style="display:flex; justify-content:space-between; font-size:0.85rem; border-top:1px solid rgba(255,255,255,0.05); padding-top:0.4rem; margin-top:0.4rem">
                            <span style="color:var(--text-muted)">Naked Yield / ROI (on Total Margin):</span>
                            <b class="mono" id="trade-modal-naked-roi" style="color:var(--primary); font-size:1rem">+${nakedRoi}%</b>
                        </div>
                    </div>

                    <div style="display:flex; gap:0.75rem; justify-content:flex-end">
                        <button class="btn" id="btn-copy-naked" onclick="App.copyNakedOrderText('${symbol}', '${type}', ${strike}, ${sellPremium}, ${lotSize}, ${nakedMargin}, ${grossPremium}, '${nakedRoi}', '${expiry}')" style="background:var(--primary); color:#fff; padding:0.65rem 1.25rem; font-size:0.85rem; border-radius:6px; font-weight:600">
                            <i class="fas fa-copy"></i> Copy Naked Sell Order
                        </button>
                        <button class="btn" onclick="document.getElementById('destrade-basket-modal').style.display='none'" style="background:rgba(255,255,255,0.1); color:var(--text-bright); padding:0.65rem 1rem; font-size:0.85rem; border-radius:6px">
                            Close
                        </button>
                    </div>
                </div>

                <!-- TAB 2: HEDGED BASKET -->
                <div id="trade-modal-hedge-sec" style="display:none">
                    ${hasHedge ? `
                        <div style="background:rgba(234,179,8,0.1); border:1px solid rgba(234,179,8,0.3); border-radius:8px; padding:0.75rem 1rem; margin-bottom:1.25rem; font-size:0.75rem; color:#facc15; display:flex; gap:0.6rem; align-items:flex-start">
                            <i class="fas fa-exclamation-triangle" style="margin-top:2px; font-size:0.9rem"></i>
                            <div>
                                <b>Execution Order:</b> ALWAYS execute <b>Leg 1 (BUY FIRST)</b> to release margin on your broker (Zerodha / Groww / Angel One), then execute <b>Leg 2 (SELL SECOND)</b>.
                            </div>
                        </div>

                        <div style="display:flex; flex-direction:column; gap:0.75rem; margin-bottom:1.25rem">
                            <div style="background:rgba(16,185,129,0.06); border:1px solid rgba(16,185,129,0.25); border-radius:8px; padding:0.85rem 1rem; display:flex; justify-content:space-between; align-items:center">
                                <div>
                                    <div style="display:flex; align-items:center; gap:6px; margin-bottom:2px">
                                        <span class="tag" style="background:#10b981; color:#000; font-weight:bold; font-size:0.65rem; padding:1px 6px">1. BUY FIRST (HEDGE)</span>
                                        <b style="color:var(--text-bright); font-size:0.95rem">${symbol} ${hedgeStrike} ${type}</b>
                                    </div>
                                    <div style="font-size:0.75rem; color:var(--text-muted)">Quantity: ${lotSize} • Product: Normal / MIS</div>
                                </div>
                                <div style="text-align:right">
                                    <div class="mono" style="font-weight:700; color:#10b981; font-size:1rem">₹${Number(hedgePremium).toFixed(2)}</div>
                                    <div style="font-size:0.7rem; color:var(--text-muted)">Cost: ₹${Math.round(hedgePremium * lotSize).toLocaleString()}</div>
                                </div>
                            </div>

                            <div style="background:rgba(239,68,68,0.06); border:1px solid rgba(239,68,68,0.25); border-radius:8px; padding:0.85rem 1rem; display:flex; justify-content:space-between; align-items:center">
                                <div>
                                    <div style="display:flex; align-items:center; gap:6px; margin-bottom:2px">
                                        <span class="tag" style="background:#ef4444; color:#fff; font-weight:bold; font-size:0.65rem; padding:1px 6px">2. SELL SECOND (MAIN)</span>
                                        <b style="color:var(--text-bright); font-size:0.95rem">${symbol} ${strike} ${type}</b>
                                    </div>
                                    <div style="font-size:0.75rem; color:var(--text-muted)">Quantity: ${lotSize} • Product: Normal / MIS</div>
                                </div>
                                <div style="text-align:right">
                                    <div class="mono" style="font-weight:700; color:#ef4444; font-size:1rem">₹${Number(sellPremium).toFixed(2)}</div>
                                    <div style="font-size:0.7rem; color:var(--text-muted)">Rec: ₹${Math.round(sellPremium * lotSize).toLocaleString()}</div>
                                </div>
                            </div>
                        </div>

                        <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:0.9rem 1rem; margin-bottom:1.25rem">
                            <div style="display:flex; justify-content:space-between; margin-bottom:0.4rem; font-size:0.85rem">
                                <span style="color:var(--text-muted)">Net Cash Premium Received:</span>
                                <b class="mono" style="color:var(--up); font-size:0.95rem">₹${netPremium.toFixed(2)} (₹${Number(netCredit).toLocaleString()})</b>
                            </div>
                            <div style="display:flex; justify-content:space-between; margin-bottom:0.2rem; font-size:0.85rem">
                                <span style="color:var(--text-muted)">Hedged Total Margin Required:</span>
                                <b class="mono" id="basket-capital-val" style="color:var(--text-bright); font-size:1.05rem">₹${Number(basketMargin).toLocaleString()}</b>
                            </div>
                            <div id="basket-breakdown" style="font-size:0.75rem; color:var(--text-muted); text-align:right; margin-bottom:0.2rem">
                            </div>
                            <div id="basket-live-badge" style="font-size:0.75rem; color:var(--text-muted); text-align:right; margin-bottom:0.4rem">
                                <i class="fas fa-shield-alt" style="color:var(--primary)"></i> Zerodha SPAN Model (Total Margin)
                            </div>
                            <div style="display:flex; justify-content:space-between; margin-bottom:0.4rem; font-size:0.8rem">
                                <span style="color:var(--text-muted)">Capital Saved vs Naked:</span>
                                <span id="basket-save-val" style="color:#10b981; font-weight:600">Save ${marginSavedPercent}% (₹${Number(marginSaved).toLocaleString()})</span>
                            </div>
                            <div style="display:flex; justify-content:space-between; font-size:0.85rem; border-top:1px solid rgba(255,255,255,0.05); padding-top:0.4rem; margin-top:0.4rem">
                                <span style="color:var(--text-muted)">Est. Hedged ROI:</span>
                                <b class="mono" id="basket-roi-val" style="color:var(--primary); font-size:1rem">+${hedgedRoi}%</b>
                            </div>
                        </div>

                        <div style="display:flex; gap:0.75rem; justify-content:flex-end">
                            <button class="btn" id="btn-copy-basket" onclick="App.copyBasketText('${symbol}', '${type}', ${strike}, ${hedgeStrike}, ${sellPremium}, ${hedgePremium}, ${lotSize}, ${basketMargin}, ${netCredit}, '${hedgedRoi}', '${expiry}')" style="background:#10b981; color:#000; padding:0.65rem 1.25rem; font-size:0.85rem; border-radius:6px; font-weight:700">
                                <i class="fas fa-copy"></i> Copy Hedged Basket Order
                            </button>
                            <button class="btn" onclick="document.getElementById('destrade-basket-modal').style.display='none'" style="background:rgba(255,255,255,0.1); color:var(--text-bright); padding:0.65rem 1rem; font-size:0.85rem; border-radius:6px">
                                Close
                            </button>
                        </div>
                    ` : `
                        <div style="padding:2rem; text-align:center; color:var(--text-muted)">
                            <i class="fas fa-info-circle" style="font-size:2rem; margin-bottom:0.75rem; color:var(--primary)"></i>
                            <p style="font-size:0.9rem">No suitable OTM hedge leg found for this script. Execute as a Naked Sell or adjust OTM range.</p>
                            <button class="btn" onclick="App.switchTradeModalTab('naked')" style="background:var(--primary); color:#fff; padding:0.5rem 1rem; border-radius:6px; font-size:0.85rem; margin-top:1rem">
                                View High Premium Naked Order
                            </button>
                        </div>
                    `}
                </div>
            </div>
        `;
        modal.style.display = 'flex';

        // Dynamically fetch and verify live Zerodha SPAN in real time (both hedge and naked legs)
        if (window.nseApi && window.nseApi.fetchZerodhaSpanMargin) {
            const nakedReqEl = document.getElementById('trade-modal-naked-margin');
            const nakedBadgeEl = document.getElementById('trade-modal-naked-badge');
            const nakedRoiEl = document.getElementById('trade-modal-naked-roi');
            const copyNakedBtn = document.getElementById('btn-copy-naked');

            const hedgedReqEl = document.getElementById('basket-capital-val');
            const hedgeBadgeEl = document.getElementById('basket-live-badge');
            const hedgeSaveEl = document.getElementById('basket-save-val');
            const hedgeRoiEl = document.getElementById('basket-roi-val');
            const copyBasketBtn = document.getElementById('btn-copy-basket');

            if (nakedBadgeEl) {
                nakedBadgeEl.innerHTML = `<span style="color:var(--text-muted)"><i class="fas fa-sync fa-spin"></i> Fetching live Zerodha SPAN...</span>`;
            }

            const hedgePromise = hasHedge ? window.nseApi.fetchZerodhaSpanMargin(symbol, strike, type, lotSize, expiry, hedgeStrike) : Promise.resolve(null);
            const nakedPromise = window.nseApi.fetchZerodhaSpanMargin(symbol, strike, type, lotSize, expiry, null);

            Promise.all([hedgePromise, nakedPromise]).then(([liveHedge, liveNaked]) => {
                let actualNakedMargin = nakedMargin;
                if (liveNaked && liveNaked.total > 0) {
                    actualNakedMargin = liveNaked.total;
                    const liveNakedRoi = grossPremium > 0 ? ((grossPremium / actualNakedMargin) * 100).toFixed(1) : nakedRoi;
                    if (nakedReqEl) nakedReqEl.textContent = `₹${Math.round(actualNakedMargin).toLocaleString()}`;
                    if (nakedRoiEl) nakedRoiEl.textContent = `+${liveNakedRoi}%`;
                    const breakdownEl = document.getElementById('trade-modal-naked-breakdown');
                    if (breakdownEl) breakdownEl.innerHTML = `SPAN: <b>₹${Math.round(liveNaked.span).toLocaleString()}</b> + Exp: <b>₹${Math.round(liveNaked.exposure).toLocaleString()}</b>`;
                    if (nakedBadgeEl) {
                        nakedBadgeEl.innerHTML = `<span style="color:#10b981; font-weight:600"><i class="fas fa-check-circle"></i> Official Zerodha SPAN (Total Margin)</span>`;
                    }
                    if (copyNakedBtn) {
                        copyNakedBtn.onclick = () => App.copyNakedOrderText(symbol, type, strike, sellPremium, lotSize, Math.round(actualNakedMargin), grossPremium, liveNakedRoi, expiry);
                    }
                }

                if (liveHedge && liveHedge.total > 0) {
                    const hedgedTotal = liveHedge.total;
                    const liveSaved = Math.max(0, actualNakedMargin - hedgedTotal);
                    const liveSavedPct = actualNakedMargin > 0 ? Math.round((liveSaved / actualNakedMargin) * 100) : 0;
                    const liveHedgedRoi = netCredit > 0 ? ((netCredit / hedgedTotal) * 100).toFixed(1) : hedgedRoi;

                    if (hedgedReqEl) hedgedReqEl.textContent = `₹${Math.round(hedgedTotal).toLocaleString()}`;
                    const hBreakdownEl = document.getElementById('basket-breakdown');
                    if (hBreakdownEl) hBreakdownEl.innerHTML = `SPAN: <b>₹${Math.round(liveHedge.span).toLocaleString()}</b> + Exp: <b>₹${Math.round(liveHedge.exposure).toLocaleString()}</b>`;
                    if (hedgeBadgeEl) {
                        hedgeBadgeEl.innerHTML = `<span style="color:#10b981; font-weight:600"><i class="fas fa-check-circle"></i> Official Zerodha SPAN (Hedged Total Margin)</span>`;
                    }
                    if (hedgeSaveEl) {
                        hedgeSaveEl.textContent = `Save ${liveSavedPct}% (₹${Math.round(liveSaved).toLocaleString()})`;
                    }
                    if (hedgeRoiEl) {
                        hedgeRoiEl.textContent = `+${liveHedgedRoi}%`;
                    }
                    if (copyBasketBtn) {
                        copyBasketBtn.onclick = () => App.copyBasketText(symbol, type, strike, hedgeStrike, sellPremium, hedgePremium, lotSize, Math.round(hedgedTotal), netCredit, liveHedgedRoi, expiry);
                    }
                }
            }).catch(() => { });
        }
    },

    openBasketModal(symbol, type, strike, hedgeStrike, sellPremium, hedgePremium, lotSize, basketMargin, nakedMargin, netCredit, roi, expiry) {
        const grossPremium = Math.round(sellPremium * lotSize);
        const nakedRoi = nakedMargin > 0 ? ((grossPremium / nakedMargin) * 100).toFixed(1) : roi;
        return this.openTradeDetailsModal(symbol, type, strike, hedgeStrike, sellPremium, hedgePremium, lotSize, nakedMargin, basketMargin, grossPremium, netCredit, nakedRoi, roi, expiry);
    },

    async copyNakedOrderText(symbol, type, strike, sellPremium, lotSize, nakedMargin, grossPremium, nakedRoi, expiry) {
        const text = `NAKED SELL ORDER: ${symbol} (${expiry || 'Current'})
` +
            `ACTION: SELL ${symbol} ${strike} ${type}
` +
            `QUANTITY: ${lotSize}
` +
            `LTP: ₹${sellPremium}
` +
            `Gross Premium Received: ₹${Number(grossPremium).toLocaleString()}
` +
            `Required Margin: ₹${Number(nakedMargin).toLocaleString()} (+${nakedRoi}% ROI)`;

        try {
            await navigator.clipboard.writeText(text);
            alert('✅ Naked Sell Order copied to clipboard!\n\n' + text);
        } catch (e) {
            prompt('Copy Naked Order:', text);
        }
    },

    async copyBasketText(symbol, type, strike, hedgeStrike, sellPremium, hedgePremium, lotSize, basketMargin, netCredit, roi, expiry) {
        const text = `BASKET ORDER: ${symbol} (${expiry || 'Current'})
` +
            `LEG 1: BUY ${symbol} ${hedgeStrike} ${type} | Qty: ${lotSize} | LTP: ₹${hedgePremium}
` +
            `LEG 2: SELL ${symbol} ${strike} ${type} | Qty: ${lotSize} | LTP: ₹${sellPremium}
` +
            `Net Credit: ₹${Number(netCredit).toLocaleString()} (+${roi}% ROI)
` +
            `Hedged Margin: ₹${Number(basketMargin).toLocaleString()}
` +
            `*Tip: Execute Leg 1 (BUY) first to release margin on broker.*`;

        try {
            await navigator.clipboard.writeText(text);
            alert('✅ 2-Leg Basket Order copied to clipboard!\n\n' + text);
        } catch (e) {
            prompt('Copy Basket:', text);
        }
    },

    async shareTradeRecommendationSignal(symbol, type, strike, hedgeStrike, sellPremium, hedgePremium, lotSize, nakedMargin, basketMargin, grossPremium, netCredit, nakedRoi, hedgedRoi, expiry) {
        let text = `🎯 HIGH PREMIUM OPTION TRADE: ${symbol} (${expiry || 'Current'})

` +
            `CONTRACT: SELL ${symbol} ${strike} ${type} @ ₹${sellPremium}
` +
            `• Gross Premium Available: ₹${Number(grossPremium).toLocaleString()} (Qty: ${lotSize})
` +
            `• Required Margin (Naked): ₹${Number(nakedMargin).toLocaleString()} (+${nakedRoi}% ROI)

`;

        if (hedgeStrike && hedgeStrike > 0) {
            const savedPct = nakedMargin > 0 ? Math.round(((nakedMargin - basketMargin) / nakedMargin) * 100) : 0;
            text += `🛡️ HEDGE OPTION (IF REQUIRED - SAVE MARGIN):
` +
                `• Leg 1 (Buy First): BUY ${symbol} ${hedgeStrike} ${type} @ ₹${hedgePremium}
` +
                `• Leg 2 (Sell Second): SELL ${symbol} ${strike} ${type} @ ₹${sellPremium}
` +
                `• Hedged Margin: ₹${Number(basketMargin).toLocaleString()} (Save ${savedPct}%)
` +
                `• Net Cash Credit: ₹${Number(netCredit).toLocaleString()} (+${hedgedRoi}% ROI)

`;
        }
        text += `Scanned via Destrade Terminal`;

        if (navigator.share) {
            try {
                await navigator.share({ title: `${symbol} Trade Recommendation`, text });
                return;
            } catch (e) { }
        }
        try {
            await navigator.clipboard.writeText(text);
            alert('✅ Trade recommendation copied to clipboard!\n\n' + text);
        } catch (e) {
            prompt('Copy Signal:', text);
        }
    },

    async shareHedgedBasketSignal(symbol, type, strike, hedgeStrike, sellPremium, hedgePremium, lotSize, basketMargin, nakedMargin, netCredit, roi, expiry) {
        const grossPremium = Math.round(sellPremium * lotSize);
        const nakedRoi = nakedMargin > 0 ? ((grossPremium / nakedMargin) * 100).toFixed(1) : roi;
        return this.shareTradeRecommendationSignal(symbol, type, strike, hedgeStrike, sellPremium, hedgePremium, lotSize, nakedMargin, basketMargin, grossPremium, netCredit, nakedRoi, roi, expiry);
    },


    _findOptimalHedgeLeg(oiData, spot, sellStrike, type, isIndex, sellPremium, lotSize, returnList = false) {
        if (!oiData || !Array.isArray(oiData)) return null;

        const candidates = [];
        for (const row of oiData) {
            const strike = row.strikePrice;
            if (type === 'CE') {
                if (strike > sellStrike && row.CE && row.CE.lastPrice > 0 && (row.CE.openInterest || 0) > 0) {
                    const hedgeP = row.CE.lastPrice;
                    const netP = sellPremium - hedgeP;
                    // Ensure net credit is positive and retains at least 35% of sell premium
                    if (netP > 0 && hedgeP < sellPremium * 0.65) {
                        const width = Math.abs(strike - sellStrike);
                        const distPercent = ((strike - spot) / spot) * 100;
                        candidates.push({
                            strike,
                            contractId: row.CE.contractId || '',
                            premium: hedgeP,
                            oi: row.CE.openInterest,
                            netP,
                            distPercent,
                            width
                        });
                    }
                }
            } else {
                if (strike < sellStrike && row.PE && row.PE.lastPrice > 0 && (row.PE.openInterest || 0) > 0) {
                    const hedgeP = row.PE.lastPrice;
                    const netP = sellPremium - hedgeP;
                    if (netP > 0 && hedgeP < sellPremium * 0.65) {
                        const width = Math.abs(strike - sellStrike);
                        const distPercent = ((spot - strike) / spot) * 100;
                        candidates.push({
                            strike,
                            contractId: row.PE.contractId || '',
                            premium: hedgeP,
                            oi: row.PE.openInterest,
                            netP,
                            distPercent,
                            width
                        });
                    }
                }
            }
        }

        if (candidates.length === 0) return null;

        // Calculate estimated basket margin and ROI for each candidate
        for (const c of candidates) {
            const spreadRisk = c.width * lotSize;
            const expMargin = spot * lotSize * (isIndex ? 0.02 : 0.035);
            const estimatedBasketMargin = (spreadRisk * (isIndex ? 0.90 : 0.82)) + expMargin;
            c.estimatedBasketMargin = estimatedBasketMargin;
            c.estRoi = (c.netP * lotSize / estimatedBasketMargin) * 100;
        }

        // Optimize for: highest yield with lowest capital investment and best liquidity (no artificial ROI cap)
        for (const c of candidates) {
            const capitalFactor = 100000 / (c.estimatedBasketMargin + 1000);
            const oiFactor = Math.log10(c.oi + 1);
            c.score = (c.estRoi * 25) + (capitalFactor * 20) + (oiFactor * 3);
        }

        candidates.sort((a, b) => b.score - a.score);
        return returnList ? candidates.slice(0, 4) : candidates[0];
    },

    changeMarginModel(model) {
        this.state.marginModel = model;
        localStorage.setItem('destrade_margin_model', model);
        if (this.state.scannerCache && this.state.scannerCache.completed) {
            this.runTradeScanner(true);
        }
    },

    applyScannerFilters() {
        const sortEl = document.getElementById('scanner-sort-by');
        if (sortEl) {
            this.state.scannerSortBy = sortEl.value;
            localStorage.setItem('destrade_scanner_sort_by', this.state.scannerSortBy);
        }
        const minEl = document.getElementById('scanner-capital-min');
        const maxEl = document.getElementById('scanner-capital-max');
        if (minEl) {
            const valMin = parseFloat(minEl.value) || 0;
            this.state.scannerCapitalMin = valMin > 0 ? valMin : null;
            if (valMin > 0) {
                localStorage.setItem('destrade_scanner_capital_min', valMin);
            } else {
                localStorage.removeItem('destrade_scanner_capital_min');
            }
        }
        if (maxEl) {
            const valMax = parseFloat(maxEl.value) || 0;
            this.state.scannerCapitalMax = valMax > 0 ? valMax : null;
            if (valMax > 0) {
                localStorage.setItem('destrade_scanner_capital_max', valMax);
            } else {
                localStorage.removeItem('destrade_scanner_capital_max');
            }
        }

        const minOtmEl = document.getElementById('scanner-otm-min');
        const maxOtmEl = document.getElementById('scanner-otm-max');
        if (minOtmEl) {
            this.state.scannerOtmMin = parseFloat(minOtmEl.value) || 4;
            localStorage.setItem('destrade_scanner_otm_min', this.state.scannerOtmMin);
        }
        if (maxOtmEl) {
            this.state.scannerOtmMax = parseFloat(maxOtmEl.value) || 10;
            localStorage.setItem('destrade_scanner_otm_max', this.state.scannerOtmMax);
        }

        if (this.state.scannerCache && this.state.scannerCache.completed) {
            this._renderScannerResults(this.state.scannerCache.sell, this.state.scannerCache.buy);
        }
    },

    renderTradeRecommendations(container) {
        container.innerHTML = `
            <div class="card glass" style="padding: 1.5rem; margin-bottom: 1.5rem;">
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:1rem">
                    <div>
                        <h3 style="margin-bottom:0.5rem"><i class="fas fa-chart-line"></i> Global Trade Recommendations (High Available Premium)</h3>
                        <p style="color:var(--text-muted); font-size:0.9rem">
                            Scans all F&O scripts to identify option contracts where the most cash premium is available, with optional margin-saving hedges.
                        </p>
                    </div>
                </div>
                
                <div class="scanner-controls-container" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.85rem; margin-top:1.25rem; padding-top:1.25rem; border-top:1px solid rgba(255,255,255,0.05); max-width:100%; box-sizing:border-box;">
                    <!-- Scanner Controls -->
                    <div class="scanner-controls-row" style="display:flex; align-items:center; gap:0.65rem; flex-wrap:wrap; max-width:100%; box-sizing:border-box;">
                        <select id="scanner-sort-by" onchange="App.applyScannerFilters()" style="background:var(--bg-glass); color:var(--text-bright); border:1px solid rgba(255,255,255,0.2); padding:0.65rem 0.9rem; border-radius:8px; font-size:0.84rem; cursor:pointer; outline:none; max-width:100%; box-sizing:border-box;">
                            <option value="premium" ${(this.state.scannerSortBy || 'premium') === 'premium' ? 'selected' : ''}>Sort: Most Premium Available (₹)</option>
                            <option value="roi" ${this.state.scannerSortBy === 'roi' ? 'selected' : ''}>Sort: Highest ROI %</option>
                            <option value="margin" ${this.state.scannerSortBy === 'margin' ? 'selected' : ''}>Sort: Lowest Margin Required</option>
                        </select>
                        <div style="background:rgba(16,185,129,0.12); color:#10b981; border:1px solid rgba(16,185,129,0.3); padding:0.65rem 0.9rem; border-radius:8px; font-size:0.82rem; font-weight:700; display:flex; align-items:center; gap:6px; max-width:100%; box-sizing:border-box;">
                            <i class="fas fa-check-circle"></i> Official Zerodha SPAN API
                        </div>
                        <select id="scanner-expiry-mode" style="background:var(--bg-glass); color:var(--text-bright); border:1px solid rgba(255,255,255,0.2); padding:0.65rem 0.9rem; border-radius:8px; font-size:0.84rem; cursor:pointer; outline:none; max-width:100%; box-sizing:border-box;">
                            <option value="current" ${this.state.scannerExpiryMode === 'current' ? 'selected' : ''}>Current Expiry (Near Month)</option>
                            <option value="next" ${this.state.scannerExpiryMode === 'next' ? 'selected' : ''}>Next Expiry (Next Month)</option>
                            <option value="far" ${this.state.scannerExpiryMode === 'far' ? 'selected' : ''}>Far Expiry (Far Month)</option>
                        </select>
                        <button class="btn chart-action-btn" id="btn-run-scanner" onclick="App.runTradeScanner(true)" style="background:var(--primary); color:white; padding:0.7rem 1.25rem; max-width:100%; box-sizing:border-box;">
                            <i class="fas fa-play"></i> Start Full Scan
                        </button>
                    </div>

                    <!-- Dynamic Filters Input panel -->
                    <div class="scanner-filters-row" style="display:flex; align-items:center; gap:0.65rem; flex-wrap:wrap; max-width:100%; box-sizing:border-box;">
                        <!-- Capital Range Inputs -->
                        <div style="display:flex; align-items:center; flex-wrap:wrap; gap:0.4rem; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.1); padding:0.45rem 0.75rem; border-radius:8px; max-width:100%; box-sizing:border-box;">
                            <label style="font-size:0.78rem; color:var(--text-muted); margin-bottom:0">Capital: ₹</label>
                            <input type="number" id="scanner-capital-min" placeholder="Min" value="${this.state.scannerCapitalMin || ''}" oninput="App.applyScannerFilters()" style="background:transparent; border:none; color:var(--text-bright); font-size:0.84rem; width:70px; outline:none; text-align:center">
                            <span style="color:var(--text-muted); font-size:0.78rem">to</span>
                            <input type="number" id="scanner-capital-max" placeholder="Max" value="${this.state.scannerCapitalMax || ''}" oninput="App.applyScannerFilters()" style="background:transparent; border:none; color:var(--text-bright); font-size:0.84rem; width:70px; outline:none; text-align:center">
                        </div>
                        
                        <!-- OTM Selector -->
                        <div style="display:flex; align-items:center; flex-wrap:wrap; gap:0.4rem; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.1); padding:0.45rem 0.75rem; border-radius:8px; max-width:100%; box-sizing:border-box;">
                            <label style="font-size:0.78rem; color:var(--text-muted); margin-bottom:0">OTM:</label>
                            <input type="number" id="scanner-otm-min" placeholder="Min %" value="${this.state.scannerOtmMin}" onchange="App.applyScannerFilters()" style="background:transparent; border:none; color:var(--text-bright); font-size:0.84rem; width:42px; outline:none; text-align:center">%
                            <span style="color:var(--text-muted); font-size:0.78rem">to</span>
                            <input type="number" id="scanner-otm-max" placeholder="Max %" value="${this.state.scannerOtmMax}" onchange="App.applyScannerFilters()" style="background:transparent; border:none; color:var(--text-bright); font-size:0.84rem; width:42px; outline:none; text-align:center">%
                        </div>
                    </div>
                </div>
                
                <div id="scanner-progress-container" style="display:none; margin-top:2rem">
                    <div style="display:flex; justify-content:space-between; font-size:0.8rem; margin-bottom:0.8rem; color:var(--text-bright)">
                        <span id="scanner-status">Fetching scripts...</span>
                        <span id="scanner-progress-text">0 / 0</span>
                    </div>
                    <div style="width:100%; height:8px; background:rgba(255,255,255,0.05); border-radius:4px; overflow:hidden;">
                        <div id="scanner-progress-bar" style="width:0%; height:100%; background:var(--primary); transition:width 0.2s ease;"></div>
                    </div>
                </div>
            </div>

            <!-- Results Section -->
            <div id="scanner-results" style="display:none;">
                <div class="movers-tabs" style="margin-bottom:1rem">
                    <button class="active" onclick="App.switchScannerTab('sell')">Best to Sell (Yield)</button>
                    <button onclick="App.switchScannerTab('buy')">Best to Buy (Momentum)</button>
                </div>
                
                <div id="scanner-sell-results" class="scanner-tab-target active"></div>
                <div id="scanner-buy-results" class="scanner-tab-target" style="display:none;"></div>
            </div>
        `;

        // Auto-show cached data if we switch views back
        if (this.state.scannerCache && this.state.scannerCache.completed) {
            setTimeout(() => this.runTradeScanner(false), 10);
        } else if (this.state.scannerCache && this.state.scannerCache.status === 'scanning') {
            document.getElementById('scanner-progress-container').style.display = 'block';
            document.getElementById('scanner-status').textContent = "Scan in progress locally...";
        }
    },

    switchScannerTab(tab) {
        document.querySelectorAll('#scanner-results .movers-tabs button').forEach((b, i) => {
            if ((tab === 'sell' && i === 0) || (tab === 'buy' && i === 1)) b.classList.add('active');
            else b.classList.remove('active');
        });
        document.getElementById('scanner-sell-results').style.display = tab === 'sell' ? 'block' : 'none';
        document.getElementById('scanner-buy-results').style.display = tab === 'buy' ? 'block' : 'none';
    },

    async runTradeScanner(force = true, isBackground = false) {
        const btn = document.getElementById('btn-run-scanner');
        const progCont = document.getElementById('scanner-progress-container');
        const pText = document.getElementById('scanner-progress-text');
        const pBar = document.getElementById('scanner-progress-bar');
        const sStatus = document.getElementById('scanner-status');
        const resultsBox = document.getElementById('scanner-results');

        const expiryModeEl = document.getElementById('scanner-expiry-mode');
        const targetExpiryMode = expiryModeEl ? expiryModeEl.value : (this.state.scannerExpiryMode || 'current');
        this.state.scannerExpiryMode = targetExpiryMode;

        const marginModelEl = document.getElementById('scanner-margin-model');
        if (marginModelEl) this.state.marginModel = marginModelEl.value;

        // If just loading from cache
        if (!force && this.state.scannerCache.completed) {
            if (resultsBox) resultsBox.style.display = 'block';
            this._renderScannerResults(this.state.scannerCache.sell, this.state.scannerCache.buy);
            return;
        }

        // Prevent multiple simultaneous scans
        if (this.state.scannerCache.status === 'scanning') return;
        this.state.scannerCache.status = 'scanning';

        if (btn) {
            btn.disabled = true;
            btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> Scanning...`;
        }
        if (progCont) progCont.style.display = 'block';
        if (resultsBox) resultsBox.style.display = 'none';

        // Sync live F&O symbols (auto-adds new listings and removes renamed/deprecated ones)
        if (typeof window.nseApi.syncDynamicFnoSymbols === 'function') {
            if (sStatus) sStatus.textContent = "Syncing active F&O universe...";
            await window.nseApi.syncDynamicFnoSymbols();
        } else if (!window.nseApi.fnoSymbols || window.nseApi.fnoSymbols.length === 0) {
            await window.nseApi.getScreenerData();
        }

        let symbols = (window.nseApi.fnoSymbols && window.nseApi.fnoSymbols.length > 0)
            ? window.nseApi.fnoSymbols
            : (this._liveSnapshot ? Object.keys(this._liveSnapshot) : []);

        if (symbols.length === 0) {
            sStatus.textContent = "Error: F&O Symbol list unavailable.";
            btn.disabled = false;
            btn.innerHTML = `<i class="fas fa-play"></i> Retry Scan`;
            return;
        }

        const buyCandidates = [];
        let sellCandidates = [];
        let completed = 0;
        const total = symbols.length;

        // Process in batches of 4 for steady, reliable parallel scanning without proxy/API rate drops
        const scanBatchSize = 4;
        for (let i = 0; i < total; i += scanBatchSize) {
            const batch = symbols.slice(i, i + scanBatchSize);
            if (sStatus) sStatus.textContent = `Analyzing ${batch[0]} and others (${targetExpiryMode.toUpperCase()} expiry)...`;

            const promises = batch.map(async (sym) => {
                try {
                    const oi = await window.nseApi.getOIClock(sym, targetExpiryMode);
                    if (!oi || !oi.data || oi.data.length === 0) return;

                    const lotSize = oi.lotSize || (typeof window.nseApi._getLotSize === 'function' ? window.nseApi._getLotSize(sym) : 100);
                    const spot = oi.underlying;
                    if (!spot || spot === 0) return;

                    const isIndex = ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY'].some(idx => sym.includes(idx));

                    const minOtmVal = parseFloat(document.getElementById('scanner-otm-min')?.value) || App.state.scannerOtmMin;
                    const maxOtmVal = parseFloat(document.getElementById('scanner-otm-max')?.value) || App.state.scannerOtmMax;

                    // Proportional scaling for indices (indices are less volatile than individual stocks)
                    const finalMinOtm = isIndex ? Math.max(0.5, minOtmVal * 0.4) : minOtmVal;
                    const finalMaxOtm = isIndex ? Math.max(1.5, maxOtmVal * 0.8) : maxOtmVal;

                    const ceMinDist = 1 + (finalMinOtm / 100);
                    const ceMaxDist = 1 + (finalMaxOtm / 100);

                    const peMaxDist = 1 - (finalMinOtm / 100);
                    const peMinDist = 1 - (finalMaxOtm / 100);

                    const ceRawCands = [];
                    const peRawCands = [];

                    for (const row of oi.data) {
                        const strike = row.strikePrice;

                        // CE Sell: Near OTM, require >= 1 lot OI liquidity
                        if (strike >= spot * ceMinDist && strike <= spot * ceMaxDist && row.CE && row.CE.lastPrice > 0 && (row.CE.openInterest || 0) >= lotSize && row.CE.contractId) {
                            ceRawCands.push({ row, strike, leg: row.CE, grossLtp: row.CE.lastPrice * lotSize });
                        }

                        // PE Sell: Near OTM, require >= 1 lot OI liquidity
                        if (strike <= spot * peMaxDist && strike >= spot * peMinDist && row.PE && row.PE.lastPrice > 0 && (row.PE.openInterest || 0) >= lotSize && row.PE.contractId) {
                            peRawCands.push({ row, strike, leg: row.PE, grossLtp: row.PE.lastPrice * lotSize });
                        }

                        // Buy Logic: ATM options with active Price, Daily OI Change > 0 & >= 1 lot OI
                        if (Math.abs(strike - spot) / spot <= 0.025) {
                            if (row.CE && row.CE.lastPrice > 0 && row.CE.pChange > 0 && (row.CE.changeinOpenInterest || 0) > 0 && (row.CE.openInterest || 0) >= lotSize) {
                                const buyMargin = isIndex ? (row.CE.lastPrice * lotSize * 0.70) : (row.CE.lastPrice * lotSize);
                                buyCandidates.push({
                                    symbol: sym, type: 'CE', strike, contractId: row.CE.contractId || '', spot, premium: row.CE.lastPrice, lotSize,
                                    margin: buyMargin,
                                    pChange: row.CE.pChange,
                                    oiChg: row.CE.changeinOpenInterest, oi: row.CE.openInterest,
                                    score: row.CE.pChange * (row.CE.changeinOpenInterest / (row.CE.openInterest || 1)) * 100,
                                    expiry: oi.currentExpiry || ''
                                });
                            }
                            if (row.PE && row.PE.lastPrice > 0 && row.PE.pChange > 0 && (row.PE.changeinOpenInterest || 0) > 0 && (row.PE.openInterest || 0) >= lotSize) {
                                const buyMargin = isIndex ? (row.PE.lastPrice * lotSize * 0.70) : (row.PE.lastPrice * lotSize);
                                buyCandidates.push({
                                    symbol: sym, type: 'PE', strike, contractId: row.PE.contractId || '', spot, premium: row.PE.lastPrice, lotSize,
                                    margin: buyMargin,
                                    pChange: row.PE.pChange,
                                    oiChg: row.PE.changeinOpenInterest, oi: row.PE.openInterest,
                                    score: row.PE.pChange * (row.PE.changeinOpenInterest / (row.PE.openInterest || 1)) * 100,
                                    expiry: oi.currentExpiry || ''
                                });
                            }
                        }
                    }

                    const pickBestLiquidSell = async (rawList, optType) => {
                        if (rawList.length === 0) return null;
                        rawList.sort((a, b) => b.grossLtp - a.grossLtp);
                        const topToCheck = rawList.slice(0, 4);
                        const depths = await Promise.all(topToCheck.map(c => window.nseApi.getContractDepthGroww(c.leg.contractId)));

                        let bestSell = null;
                        for (let idx = 0; idx < topToCheck.length; idx++) {
                            const c = topToCheck[idx];
                            const depth = depths[idx];
                            // Strictly require live Best Bid > 0 and Bid Qty >= 1 lot (reject illiquid/zero-bid contracts)
                            if (!depth || depth.bid <= 0 || depth.bidQty < lotSize) continue;
                            // Reject broken/illiquid spreads (> 65% wide)
                            if (depth.ask > 0 && ((depth.ask - depth.bid) / depth.ask) > 0.65) continue;

                            const sellBid = depth.bid;
                            const grossPremium = sellBid * lotSize;
                            if (!bestSell || grossPremium > bestSell.grossPremium) {
                                bestSell = {
                                    symbol: sym,
                                    type: optType,
                                    strike: c.strike,
                                    contractId: c.leg.contractId,
                                    spot,
                                    premium: sellBid,
                                    bidQty: depth.bidQty,
                                    askPrice: depth.ask || 0,
                                    lotSize,
                                    grossPremium,
                                    otmPercent: optType === 'CE' ? (((c.strike - spot) / spot) * 100) : (((spot - c.strike) / spot) * 100),
                                    margin: null, nakedMargin: null, nakedRoi: 0, roi: 0,
                                    hedgedMargin: null, hedgedRoi: 0,
                                    hedgeStrike: null, hedgeContractId: '', hedgePremium: 0, hedgeAskQty: 0,
                                    netPremium: sellBid, netCredit: grossPremium,
                                    value: grossPremium, marginSaved: 0, marginSavedPercent: 0,
                                    strategyName: optType === 'CE' ? 'Bear Call Spread' : 'Bull Put Spread',
                                    iv: c.leg.impliedVolatility || 0,
                                    oiChg: c.leg.changeinOpenInterest || 0,
                                    expiry: oi.currentExpiry || '',
                                    isLiveZerodha: false,
                                    isLiveBid: true,
                                    isLiveHedgeAsk: false
                                };
                            }
                        }

                        if (!bestSell) return null;

                        // Find liquid hedge priced strictly at live Best Ask
                        const hedgeList = this._findOptimalHedgeLeg(oi.data, spot, bestSell.strike, optType, isIndex, bestSell.premium, lotSize, true);
                        if (Array.isArray(hedgeList) && hedgeList.length > 0) {
                            const hDepths = await Promise.all(hedgeList.map(h => h.contractId ? window.nseApi.getContractDepthGroww(h.contractId) : Promise.resolve(null)));
                            for (let hIdx = 0; hIdx < hedgeList.length; hIdx++) {
                                const h = hedgeList[hIdx];
                                const hd = hDepths[hIdx];
                                if (!hd || hd.ask <= 0 || hd.askQty < lotSize) continue;
                                if (hd.ask >= bestSell.premium * 0.65) continue;
                                if (hd.bid > 0 && ((hd.ask - hd.bid) / hd.ask) > 0.65) continue;

                                bestSell.hedgeStrike = h.strike;
                                bestSell.hedgeContractId = h.contractId || '';
                                bestSell.hedgePremium = hd.ask;
                                bestSell.hedgeAskQty = hd.askQty;
                                bestSell.isLiveHedgeAsk = true;
                                bestSell.netPremium = Math.max(0.05, bestSell.premium - hd.ask);
                                bestSell.netCredit = bestSell.netPremium * lotSize;
                                break;
                            }
                        }

                        return bestSell;
                    };

                    const [bestCEForSym, bestPEForSym] = await Promise.all([
                        pickBestLiquidSell(ceRawCands, 'CE'),
                        pickBestLiquidSell(peRawCands, 'PE')
                    ]);

                    if (bestCEForSym) sellCandidates.push(bestCEForSym);
                    if (bestPEForSym) sellCandidates.push(bestPEForSym);
                } catch (e) {
                    // Fail silently for bad scripts
                }
            });

            await Promise.all(promises);
            completed += batch.length;
            if (pText) pText.textContent = `${completed} / ${total}`;
            if (pBar) pBar.style.width = `${(completed / total) * 100}%`;

            await new Promise(r => setTimeout(r, 60)); // Fast batch buffer
        }

        // Precision enrichment: If Zerodha Live SPAN model is active, fetch official Zerodha SPAN for top setups
        if ((this.state.marginModel || 'zerodha_live') === 'zerodha_live' && sellCandidates.length > 0) {
            if (sStatus) sStatus.textContent = "Fetching official Zerodha SPAN for top setups...";
            // Enrich all scanned sell candidates with official Zerodha margins (0ms instant lookup)
            const toEnrich = sellCandidates;

            for (let j = 0; j < toEnrich.length; j++) {
                const item = toEnrich[j];
                if (pText) pText.textContent = `Fetching Zerodha SPAN: ${j + 1} / ${toEnrich.length}`;
                try {
                    const isIdx = ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY'].some(idx => item.symbol.includes(idx));
                    const liveMargin = await this.calculateMargin(
                        item.spot, item.strike, item.premium, item.type, isIdx, item.lotSize,
                        item.expiry, item.symbol, 'zerodha_live', item.hedgeStrike, item.hedgePremium
                    );
                    if (liveMargin && liveMargin.total > 0) {
                        item.margin = liveMargin;
                        item.nakedMargin = liveMargin.nakedMargin || liveMargin.total;
                        item.hedgedMargin = liveMargin.hedgedMargin || liveMargin.total;
                        item.marginSaved = liveMargin.marginSaved || 0;
                        item.marginSavedPercent = liveMargin.marginSavedPercent || 0;
                        item.grossPremium = item.premium * item.lotSize;
                        item.netCredit = liveMargin.premiumReceivable;
                        item.nakedRoi = item.nakedMargin > 0 ? (item.grossPremium / item.nakedMargin) * 100 : 0;
                        item.hedgedRoi = item.hedgedMargin > 0 ? (item.netCredit / item.hedgedMargin) * 100 : 0;
                        item.roi = item.nakedRoi;
                        item.isLiveZerodha = true;
                    }
                } catch (e) { }
            }

            const verified = toEnrich.filter(item => item.isLiveZerodha);
            if (verified.length > 0) {
                sellCandidates = [...verified, ...sellCandidates.filter(sc => !sc.isLiveZerodha)].sort((a, b) => b.grossPremium - a.grossPremium);
            }
        }

        this.state.scannerCache = {
            sell: sellCandidates,
            buy: buyCandidates,
            status: 'idle',
            completed: true
        };

        if (sStatus) sStatus.textContent = "Scan Complete!";

        // Render Results if view is active
        try {
            if (resultsBox) {
                this._renderScannerResults(sellCandidates, buyCandidates);
                resultsBox.style.display = 'block';
            }
        } catch (err) {
            console.error("Scanner rendering error:", err);
            if (resultsBox) resultsBox.style.display = 'block';
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = `<i class="fas fa-play"></i> Re-Scan`;
            }
            if (progCont) setTimeout(() => { progCont.style.display = 'none'; }, 2000);
        }
    },

    _renderScannerResults(sell, buy) {
        const minCap = this.state.scannerCapitalMin || 0;
        const maxCap = this.state.scannerCapitalMax || Infinity;
        const sortBy = this.state.scannerSortBy || 'premium';

        let filteredSell = sell;
        let filteredBuy = buy;

        if (minCap > 0 || maxCap !== Infinity) {
            filteredSell = sell.filter(d => {
                const margin = d.nakedMargin || d.margin?.total || 0;
                return margin >= minCap && margin <= maxCap;
            });
            filteredBuy = buy.filter(d => {
                const reqMargin = typeof d.margin === 'number' ? d.margin : (d.margin?.total || 0);
                return reqMargin >= minCap && reqMargin <= maxCap;
            });
        }

        const sortFn = (a, b) => {
            if (sortBy === 'roi') {
                return (b.nakedRoi || b.roi || 0) - (a.nakedRoi || a.roi || 0);
            } else if (sortBy === 'margin') {
                return (a.nakedMargin || a.margin?.total || 0) - (b.nakedMargin || b.margin?.total || 0);
            } else {
                return (b.grossPremium || (b.premium * b.lotSize)) - (a.grossPremium || (a.premium * a.lotSize));
            }
        };

        const ceSell = filteredSell.filter(d => d.type === 'CE').sort(sortFn).slice(0, 30);
        const peSell = filteredSell.filter(d => d.type === 'PE').sort(sortFn).slice(0, 30);
        const topBuy = filteredBuy.sort((a, b) => b.score - a.score).slice(0, 50);

        const renderTable = (data, isSell, title) => {
            const emptyMsg = `<div class="card glass" style="padding:2rem;text-align:center;color:var(--text-muted)">No liquid ${title || 'options'} matched (requires live Bid/Ask orderbook depth &ge; 1 lot).</div>`;
            if (data.length === 0) return emptyMsg;

            const headerBar = title ? `
                <div style="padding: 1rem 1.25rem; border-bottom: 1px solid rgba(255,255,255,0.06); display:flex; align-items:center; flex-wrap:wrap; gap:0.6rem">
                    <i class="fas ${isSell ? (title.includes('Call') ? 'fa-arrow-down' : 'fa-arrow-up') : 'fa-bolt'}" style="color:${isSell ? (title.includes('Call') ? 'var(--down)' : 'var(--up)') : 'var(--primary)'}"></i>
                    <b style="font-size:0.88rem; letter-spacing:0.04em; text-transform:uppercase">${title}</b>
                    <span style="margin-left:auto; font-size:0.75rem; color:var(--text-muted)">Top ${data.length} Contracts</span>
                </div>` : '';

            if (isSell) {
                return `
                    ${headerBar}
                    <div style="display:grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr)); gap: 0.9rem; padding: 1rem; box-sizing: border-box;">
                        ${data.map(d => {
                            const nakedM = Math.round(d.nakedMargin || d.margin?.total || 0);
                            const hedgedM = Math.round(d.hedgedMargin || d.margin?.total || 0);
                            const grossP = Math.round(d.grossPremium || (d.premium * d.lotSize));
                            const netC = Math.round(d.netCredit || (grossP - ((d.hedgePremium || 0) * d.lotSize)));
                            const isCe = d.type === 'CE';

                            return `
                                <div onclick="App.showOptionChain('${d.symbol}', '${d.expiry || ''}')" style="cursor:pointer; background:rgba(15,23,42,0.55); border:1px solid rgba(255,255,255,0.08); border-radius:12px; padding:1rem; display:flex; flex-direction:column; justify-content:space-between; gap:0.75rem; box-sizing:border-box; min-width:0; transition:border-color 0.18s;"
                                     onmouseover="this.style.borderColor='rgba(56,189,248,0.4)'"
                                     onmouseout="this.style.borderColor='rgba(255,255,255,0.08)'">
                                    
                                    <!-- Top Row: Symbol + Expiry + Sell Strike -->
                                    <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:0.5rem; flex-wrap:wrap;">
                                        <div style="min-width:0;">
                                            <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
                                                <b style="font-size:1rem; color:#f8fafc;">${d.symbol}</b>
                                                <span style="font-size:0.72rem; color:var(--text-muted);">Spot ₹${d.spot.toFixed(1)}</span>
                                            </div>
                                            <div style="font-size:0.7rem; color:var(--text-muted); margin-top:2px;">
                                                <span style="color:var(--primary); font-family:var(--font-mono)">${d.expiry || '---'}</span>
                                                • ${d.otmPercent ? `+${Math.abs(d.otmPercent).toFixed(1)}% OTM` : ''} • Lot <b style="color:#f8fafc">${d.lotSize}</b>
                                            </div>
                                        </div>
                                        <div style="text-align:right;">
                                            <div style="display:inline-flex; align-items:center; gap:5px;">
                                                <span class="tag ${isCe ? 'tag-bearish' : 'tag-bullish'}" style="font-size:0.7rem; font-weight:800;">SELL ${d.type}</span>
                                                <b class="mono" style="color:#f8fafc; font-size:0.98rem;">${d.strike}</b>
                                            </div>
                                            <div style="font-size:0.72rem; color:var(--text-muted); margin-top:2px;">
                                                Bid <span class="mono" style="color:#10b981; font-weight:700">₹${Number(d.premium).toFixed(2)}</span>
                                                ${d.bidQty ? `<span style="font-size:0.64rem;"> (${d.bidQty.toLocaleString()})</span>` : ''}
                                            </div>
                                        </div>
                                    </div>

                                    <!-- Metrics Grid: Premium | Naked Margin | Naked ROI -->
                                    <div style="display:grid; grid-template-columns:1fr 1fr auto; gap:0.5rem; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.06); border-radius:8px; padding:0.6rem 0.7rem; align-items:center;">
                                        <div style="min-width:0;">
                                            <div style="font-size:0.62rem; color:var(--text-muted); text-transform:uppercase;">Gross Premium</div>
                                            <div class="mono" style="font-weight:800; color:#10b981; font-size:0.95rem;">₹${grossP.toLocaleString()}</div>
                                            <div style="font-size:0.64rem; color:var(--text-muted);">₹${Number(d.premium).toFixed(2)}/sh</div>
                                        </div>
                                        <div style="min-width:0;">
                                            <div style="font-size:0.62rem; color:var(--text-muted); text-transform:uppercase;">Naked Margin</div>
                                            ${nakedM > 0 ? `
                                                <div class="mono" style="font-weight:700; color:#f8fafc; font-size:0.9rem;">₹${nakedM.toLocaleString()}</div>
                                                <div style="font-size:0.6rem; color:var(--text-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">SPAN ₹${Math.round(d.margin?.nakedSpan || d.margin?.span || 0).toLocaleString()} + Exp ₹${Math.round(d.margin?.nakedExposure || d.margin?.exposure || 0).toLocaleString()}</div>
                                            ` : `
                                                <button class="chart-action-btn" onclick="event.stopPropagation(); App.fetchLiveMarginForCard('${d.symbol}', ${d.strike}, '${d.type}', ${d.lotSize}, '${d.expiry || ''}', ${d.hedgeStrike || 0}, ${d.premium}, ${d.hedgePremium || 0}, this, ${d.spot || 0})" style="padding:2px 7px; font-size:0.68rem; background:rgba(59,130,246,0.15); color:#60a5fa; border:1px solid rgba(59,130,246,0.3); border-radius:4px; margin-top:2px;">
                                                    <i class="fas fa-bolt"></i> Fetch
                                                </button>
                                            `}
                                        </div>
                                        <div style="text-align:right;">
                                            ${nakedM > 0 ? `
                                                <span class="tag" style="background:rgba(16,185,129,0.15); color:#10b981; border:1px solid rgba(16,185,129,0.3); font-weight:800; font-size:0.8rem;">+${(d.nakedRoi || 0).toFixed(1)}%</span>
                                                <div style="font-size:0.6rem; color:var(--text-muted); margin-top:2px;">Naked ROI</div>
                                            ` : `<span style="color:var(--text-muted)">--</span>`}
                                        </div>
                                    </div>

                                    <!-- Hedge Box -->
                                    ${d.hedgeStrike ? `
                                        <div style="background:rgba(255,255,255,0.025); border:1px solid rgba(255,255,255,0.07); border-radius:8px; padding:0.55rem 0.7rem; font-size:0.74rem;">
                                            <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem; margin-bottom:4px;">
                                                <span style="display:inline-flex; align-items:center; gap:4px;">
                                                    <span class="tag" style="background:rgba(16,185,129,0.2); color:#10b981; font-weight:700; font-size:0.58rem; padding:1px 5px">BUY HEDGE</span>
                                                    <b class="mono" style="color:#f8fafc">${d.hedgeStrike} ${d.type}</b>
                                                </span>
                                                <span class="mono" style="color:#ef4444; font-weight:700">@ Ask ₹${Number(d.hedgePremium).toFixed(2)}</span>
                                            </div>
                                            <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem;">
                                                <span style="color:var(--text-muted); font-size:0.7rem;">Hedged Margin:</span>
                                                <span class="mono" style="color:#f8fafc; font-weight:700;">
                                                    ${d.isLiveZerodha && hedgedM ? `₹${hedgedM.toLocaleString()}` : `<span style="color:var(--text-muted)">Pending</span>`}
                                                    ${d.marginSavedPercent > 0 ? `<span style="color:#10b981; font-size:0.66rem; margin-left:4px">(-${d.marginSavedPercent}%)</span>` : ''}
                                                </span>
                                            </div>
                                            ${(d.margin?.hedgedSpan || d.margin?.span) ? `
                                                <div style="font-size:0.61rem; color:var(--text-muted); text-align:right;">
                                                    SPAN ₹${Math.round(d.margin.hedgedSpan || d.margin.span).toLocaleString()} + Exp ₹${Math.round(d.margin.hedgedExposure || d.margin.exposure).toLocaleString()}
                                                </div>
                                            ` : ''}
                                            <div style="display:flex; justify-content:space-between; align-items:center; border-top:1px dashed rgba(255,255,255,0.08); margin-top:4px; padding-top:4px;">
                                                <span style="color:var(--text-muted); font-size:0.7rem;">Net Credit:</span>
                                                <span class="mono" style="color:var(--up); font-weight:800;">₹${netC.toLocaleString()} <span style="font-size:0.66rem; color:var(--primary)">(+${(d.hedgedRoi || 0).toFixed(1)}% ROI)</span></span>
                                            </div>
                                        </div>
                                    ` : `
                                        <div style="font-size:0.72rem; color:var(--text-muted); padding:0.35rem 0.6rem; background:rgba(255,255,255,0.02); border-radius:6px;">
                                            <i class="fas fa-minus-circle"></i> Naked Only (no liquid OTM hedge)
                                        </div>
                                    `}

                                    <!-- Actions -->
                                    <div style="display:flex; gap:0.5rem;">
                                        <button class="chart-action-btn" onclick="event.stopPropagation(); App.openTradeDetailsModal('${d.symbol}', '${d.type}', ${d.strike}, ${d.hedgeStrike || 0}, ${parseFloat(d.premium).toFixed(2)}, ${parseFloat(d.hedgePremium || 0).toFixed(2)}, ${d.lotSize}, ${nakedM}, ${hedgedM}, ${grossP}, ${netC}, ${(d.nakedRoi || 0).toFixed(1)}, ${(d.hedgedRoi || 0).toFixed(1)}, '${d.expiry || ''}')" style="flex:1; padding:0.5rem 0.75rem; background:rgba(59,130,246,0.2); color:#60a5fa; border:1px solid rgba(59,130,246,0.4); border-radius:6px; font-weight:600; font-size:0.78rem; display:flex; align-items:center; justify-content:center; gap:0.35rem;">
                                            <i class="fas fa-bolt"></i> Trade / Hedge
                                        </button>
                                        <button class="chart-action-btn" onclick="event.stopPropagation(); App.shareTradeRecommendationSignal('${d.symbol}', '${d.type}', ${d.strike}, ${d.hedgeStrike || 0}, ${parseFloat(d.premium).toFixed(2)}, ${parseFloat(d.hedgePremium || 0).toFixed(2)}, ${d.lotSize}, ${nakedM}, ${hedgedM}, ${grossP}, ${netC}, ${(d.nakedRoi || 0).toFixed(1)}, ${(d.hedgedRoi || 0).toFixed(1)}, '${d.expiry || ''}')" style="padding:0.5rem 0.75rem; background:rgba(16,185,129,0.15); color:#10b981; border:1px solid rgba(16,185,129,0.3); border-radius:6px; font-size:0.78rem;" title="Share Signal">
                                            <i class="fas fa-share-alt"></i>
                                        </button>
                                    </div>
                                </div>
                            `;
                        }).join('')}
                    </div>
                `;
            }

            return `
                ${headerBar}
                <div style="display:grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr)); gap: 0.85rem; padding: 1rem; box-sizing: border-box;">
                    ${data.map(d => `
                        <div onclick="App.showOptionChain('${d.symbol}', '${d.expiry || ''}')" style="cursor:pointer; background:rgba(15,23,42,0.55); border:1px solid rgba(255,255,255,0.08); border-radius:10px; padding:0.9rem; display:flex; flex-direction:column; gap:0.55rem; box-sizing:border-box; min-width:0;">
                            <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem;">
                                <div>
                                    <b style="color:#f8fafc; font-size:0.95rem;">${d.symbol}</b>
                                    <span style="font-size:0.72rem; color:var(--text-muted); margin-left:4px;">₹${d.spot.toFixed(1)}</span>
                                </div>
                                <span class="tag ${d.type === 'CE' ? 'tag-bullish' : 'tag-bearish'}" style="font-size:0.7rem; font-weight:700;">BUY ${d.type} ${d.strike}</span>
                            </div>
                            <div style="display:flex; justify-content:space-between; font-size:0.78rem; color:var(--text-muted);">
                                <span>Prem: <b class="mono" style="color:#f8fafc">₹${parseFloat(d.premium).toFixed(2)}</b></span>
                                <span>Lot: <b class="mono" style="color:#f8fafc">${d.lotSize}</b></span>
                                <span class="up mono">+${d.pChange.toFixed(1)}%</span>
                            </div>
                            <div style="display:flex; justify-content:space-between; align-items:center; border-top:1px solid rgba(255,255,255,0.06); padding-top:0.5rem;">
                                <span style="font-size:0.74rem; color:var(--text-muted);">Est. Cap: <b class="mono" style="color:#f8fafc">₹${Math.round(d.margin).toLocaleString()}</b> • Score: <b style="color:var(--primary)">${d.score.toFixed(1)}</b></span>
                                <button class="chart-action-btn" onclick="event.stopPropagation(); App.shareTradeSignal('${d.symbol}', '${d.type}', ${d.strike}, ${parseFloat(d.premium).toFixed(2)}, ${Math.round(d.margin?.total || d.margin || 0)}, ${(d.score || 0).toFixed(1)})" style="padding:0.3rem 0.6rem; background:rgba(16,185,129,0.15); color:#10b981; border:1px solid rgba(16,185,129,0.3); border-radius:6px;" title="Share Trade Signal">
                                    <i class="fas fa-share-alt"></i>
                                </button>
                            </div>
                        </div>
                    `).join('')}
                </div>
            `;
        };

        document.getElementById('scanner-sell-results').innerHTML = `
            <div class="card glass" style="padding:0; overflow:hidden; margin-bottom: 2rem;">${renderTable(ceSell, true, 'Call Options (CE) - High Available Premium')}</div>
            <div class="card glass" style="padding:0; overflow:hidden">${renderTable(peSell, true, 'Put Options (PE) - High Available Premium')}</div>
        `;
        document.getElementById('scanner-buy-results').innerHTML = `<div class="card glass" style="padding:0; overflow:hidden">${renderTable(topBuy, false, 'Momentum Buying Opportunities')}</div>`;
    },

    // ===== ATM LIQUIDITY ARBITRAGE SCANNER (OI Clock) =====
    renderLiquidityArbitrage(container) {
        const cache = this.state.arbitrageCache || { candidates: [], status: 'idle', completed: false };
        const sortVal = this.state.arbitrageSort || 'cashGap';
        const typeVal = this.state.arbitrageType || 'CE';
        const minGapVal = this.state.arbitrageMinGap !== undefined ? this.state.arbitrageMinGap : 2000;
        const universeVal = this.state.arbitrageUniverse || 'top50';
        const expiryVal = this.state.arbitrageExpiry || 'current';

        container.innerHTML = `
            <div class="card glass" style="padding: 1.5rem; margin-bottom: 1.5rem;">
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:1rem">
                    <div>
                        <h3 style="margin-bottom:0.35rem; display:flex; align-items:center; gap:0.5rem">
                            <i class="fas fa-coins" style="color:#f59e0b"></i> ATM Liquidity Arbitrage (Bid-Ask Spread Capture)
                            <span style="font-size:0.68rem; background:rgba(245,158,11,0.15); color:#f59e0b; border:1px solid rgba(245,158,11,0.3); padding:0.15rem 0.5rem; border-radius:999px; font-weight:800">SPREAD ALPHA</span>
                        </h3>
                        <p style="color:var(--text-muted); font-size:0.86rem; margin:0">
                            Scans ATM Option contracts with wide Bid-Ask Liquidity Gaps. Calculated strictly by <strong>Lot Size</strong> to reveal the highest cash spread opportunities for market-making and limit order capture.
                        </p>
                    </div>
                </div>

                <!-- Controls Bar -->
                <div class="scanner-controls-container" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.75rem; margin-top:1.25rem; padding-top:1.25rem; border-top:1px solid rgba(255,255,255,0.06)">
                    <div class="scanner-controls-row" style="display:flex; align-items:center; gap:0.6rem; flex-wrap:wrap">
                        <!-- Contract Type -->
                        <select id="arb-type" onchange="App.applyArbitrageFilters()" style="background:var(--bg-glass); color:var(--text-bright); border:1px solid rgba(255,255,255,0.2); padding:0.65rem 0.9rem; border-radius:8px; font-size:0.82rem; cursor:pointer; outline:none">
                            <option value="CE" ${typeVal === 'CE' ? 'selected' : ''}>🎯 ATM Calls (CE Only)</option>
                            <option value="PE" ${typeVal === 'PE' ? 'selected' : ''}>🎯 ATM Puts (PE Only)</option>
                            <option value="ALL" ${typeVal === 'ALL' ? 'selected' : ''}>⚖️ Both (CE & PE)</option>
                        </select>

                        <!-- Sort By -->
                        <select id="arb-sort" onchange="App.applyArbitrageFilters()" style="background:var(--bg-glass); color:var(--text-bright); border:1px solid rgba(255,255,255,0.2); padding:0.65rem 0.9rem; border-radius:8px; font-size:0.82rem; cursor:pointer; outline:none">
                            <option value="cashGap" ${sortVal === 'cashGap' ? 'selected' : ''}>Sort: Highest Cash Spread (₹ / Lot)</option>
                            <option value="spreadPct" ${sortVal === 'spreadPct' ? 'selected' : ''}>Sort: Widest Spread % (Gap %)</option>
                            <option value="lotSize" ${sortVal === 'lotSize' ? 'selected' : ''}>Sort: Largest Lot Size</option>
                            <option value="roi" ${sortVal === 'roi' ? 'selected' : ''}>Sort: Highest Arbitrage ROI %</option>
                        </select>

                        <!-- Min Cash Gap -->
                        <select id="arb-min-gap" onchange="App.applyArbitrageFilters()" style="background:var(--bg-glass); color:var(--text-bright); border:1px solid rgba(255,255,255,0.2); padding:0.65rem 0.9rem; border-radius:8px; font-size:0.82rem; cursor:pointer; outline:none">
                            <option value="0" ${minGapVal == 0 ? 'selected' : ''}>Min Gap: All</option>
                            <option value="1500" ${minGapVal == 1500 ? 'selected' : ''}>Min Gap: > ₹1,500 / Lot</option>
                            <option value="2500" ${minGapVal == 2500 ? 'selected' : ''}>Min Gap: > ₹2,500 / Lot</option>
                            <option value="5000" ${minGapVal == 5000 ? 'selected' : ''}>Min Gap: > ₹5,000 / Lot</option>
                            <option value="10000" ${minGapVal == 10000 ? 'selected' : ''}>Min Gap: > ₹10,000 / Lot</option>
                        </select>

                        <!-- Universe -->
                        <select id="arb-universe" onchange="App.applyArbitrageFilters()" style="background:var(--bg-glass); color:var(--text-bright); border:1px solid rgba(255,255,255,0.2); padding:0.65rem 0.9rem; border-radius:8px; font-size:0.82rem; cursor:pointer; outline:none">
                            <option value="top50" ${universeVal === 'top50' ? 'selected' : ''}>⚡ Top High-Lot F&O Alpha (Fast)</option>
                            <option value="all" ${universeVal === 'all' ? 'selected' : ''}>🌐 All F&O Stocks (200+ Universe)</option>
                            <option value="indices" ${universeVal === 'indices' ? 'selected' : ''}>🏛️ Indices Only (Nifty, BankNifty)</option>
                        </select>

                        <!-- Expiry -->
                        <select id="arb-expiry" onchange="App.applyArbitrageFilters()" style="background:var(--bg-glass); color:var(--text-bright); border:1px solid rgba(255,255,255,0.2); padding:0.65rem 0.9rem; border-radius:8px; font-size:0.82rem; cursor:pointer; outline:none">
                            <option value="current" ${expiryVal === 'current' ? 'selected' : ''}>Current Expiry (Near Month)</option>
                            <option value="next" ${expiryVal === 'next' ? 'selected' : ''}>Next Expiry</option>
                        </select>
                    </div>

                    <button class="btn chart-action-btn" id="btn-run-arbitrage" onclick="App.runArbitrageScanner(true)" style="background:linear-gradient(135deg, #f59e0b, #d97706); color:#fff; font-weight:800; padding:0.7rem 1.4rem; border-radius:8px; display:flex; align-items:center; gap:0.5rem; cursor:pointer; border:none; transition:transform 0.15s">
                        <i class="fas fa-play"></i> Scan ATM Arbitrage
                    </button>
                </div>

                <!-- Progress Bar -->
                <div id="arb-progress-container" style="display:none; margin-top:1.5rem">
                    <div style="display:flex; justify-content:space-between; font-size:0.8rem; margin-bottom:0.5rem; color:var(--text-bright)">
                        <span id="arb-status">Scanning ATM contracts...</span>
                        <span id="arb-progress-text">0 / 0</span>
                    </div>
                    <div style="width:100%; height:6px; background:rgba(255,255,255,0.06); border-radius:3px; overflow:hidden;">
                        <div id="arb-progress-bar" style="width:0%; height:100%; background:linear-gradient(90deg, #f59e0b, #10b981); transition:width 0.2s ease;"></div>
                    </div>
                </div>
            </div>

            <!-- Results Section -->
            <div id="arb-results">
                <div id="arb-results-container"></div>
            </div>
        `;

        if (cache && cache.completed && cache.candidates && cache.candidates.length > 0) {
            this.applyArbitrageFilters();
        } else {
            setTimeout(() => this.runArbitrageScanner(false), 50);
        }
    },

    applyArbitrageFilters() {
        const typeEl = document.getElementById('arb-type');
        const sortEl = document.getElementById('arb-sort');
        const minGapEl = document.getElementById('arb-min-gap');
        const universeEl = document.getElementById('arb-universe');
        const expiryEl = document.getElementById('arb-expiry');

        if (typeEl) this.state.arbitrageType = typeEl.value;
        if (sortEl) this.state.arbitrageSort = sortEl.value;
        if (minGapEl) this.state.arbitrageMinGap = parseFloat(minGapEl.value) || 0;
        if (universeEl) this.state.arbitrageUniverse = universeEl.value;
        if (expiryEl) this.state.arbitrageExpiry = expiryEl.value;

        const cache = this.state.arbitrageCache;
        if (!cache || !cache.candidates || cache.candidates.length === 0) return;

        let list = [...cache.candidates];

        // Filter by contract type
        const type = this.state.arbitrageType || 'CE';
        if (type !== 'ALL') {
            list = list.filter(c => c.type === type);
        }

        // Filter by min cash gap
        const minGap = this.state.arbitrageMinGap || 0;
        if (minGap > 0) {
            list = list.filter(c => c.cashGap >= minGap);
        }

        // Sort
        const sort = this.state.arbitrageSort || 'cashGap';
        if (sort === 'cashGap') {
            list.sort((a, b) => b.cashGap - a.cashGap);
        } else if (sort === 'spreadPct') {
            list.sort((a, b) => b.spreadPct - a.spreadPct);
        } else if (sort === 'lotSize') {
            list.sort((a, b) => b.lotSize - a.lotSize);
        } else if (sort === 'roi') {
            list.sort((a, b) => b.roi - a.roi);
        }

        this._renderArbitrageResults(list);
    },

    async runArbitrageScanner(force = true) {
        const btn = document.getElementById('btn-run-arbitrage');
        const progCont = document.getElementById('arb-progress-container');
        const pText = document.getElementById('arb-progress-text');
        const pBar = document.getElementById('arb-progress-bar');
        const sStatus = document.getElementById('arb-status');
        const resultsCont = document.getElementById('arb-results-container');

        if (!force && this.state.arbitrageCache && this.state.arbitrageCache.completed && this.state.arbitrageCache.candidates.length > 0) {
            this.applyArbitrageFilters();
            return;
        }

        if (this.state.arbitrageCache.status === 'scanning') return;
        this.state.arbitrageCache.status = 'scanning';

        if (btn) {
            btn.disabled = true;
            btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> Scanning...`;
        }
        if (progCont) progCont.style.display = 'block';

        const universe = this.state.arbitrageUniverse || 'top50';
        const targetExpiry = this.state.arbitrageExpiry || 'current';

        const highLotSymbols = [
            'IDEA', 'YESBANK', 'SUZLON', 'SAGILITY', 'IDFCFIRSTB', 'PNB', 'UJJIVANSFB', 'GMRAIRPORT',
            'NHPC', 'CANBK', 'NMDC', 'MAHABANK', 'NBCC', 'INOXWIND', 'MOTHERSON', 'BHEL', 'BANKBARODA',
            'NATIONALUM', 'SAIL', 'TATASTEEL', 'ONGC', 'IOC', 'PFC', 'RECLTD', 'HINDCOPPER', 'BEL',
            'NTPC', 'COALINDIA', 'VEDL', 'ZEEL', 'ADANIPOWER', 'EXIDEIND', 'ABCAPITAL', 'ASHOKLEY',
            'FEDERALBNK', 'AMBUJACEM', 'HINDPETRO', 'BPCL', 'POWERGRID', 'TATAPOWER', 'NIFTY', 'BANKNIFTY'
        ];

        let symbols = [];
        if (universe === 'top50') {
            symbols = highLotSymbols;
        } else if (universe === 'indices') {
            symbols = ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY'];
        } else {
            symbols = (window.nseApi.fnoSymbols && window.nseApi.fnoSymbols.length > 0)
                ? window.nseApi.fnoSymbols
                : (window.nseApi._zerodhaContracts ? Object.keys(window.nseApi._zerodhaContracts) : highLotSymbols);
        }

        const candidates = [];
        let completed = 0;
        const total = symbols.length;
        const batchSize = 4;

        for (let i = 0; i < total; i += batchSize) {
            const batch = symbols.slice(i, i + batchSize);
            if (sStatus) sStatus.textContent = `Analyzing ${batch[0]} and others for ATM Bid-Ask Gaps...`;

            const promises = batch.map(async (sym) => {
                try {
                    const oi = await window.nseApi.getOIClock(sym, targetExpiry);
                    if (!oi || !oi.data || oi.data.length === 0) return;

                    const spot = oi.underlying;
                    if (!spot || spot <= 0) return;

                    const lotSize = oi.lotSize || (typeof window.nseApi._getLotSize === 'function' ? window.nseApi._getLotSize(sym) : 100);
                    if (!lotSize || lotSize <= 0) return;

                    // Find ATM row (closest strike to spot)
                    let atmRow = null;
                    let minDiff = Infinity;
                    for (const row of oi.data) {
                        const diff = Math.abs(row.strikePrice - spot);
                        if (diff < minDiff) {
                            minDiff = diff;
                            atmRow = row;
                        }
                    }
                    if (!atmRow) return;

                    await Promise.all(['CE', 'PE'].map(async (type) => {
                        const leg = type === 'CE' ? atmRow.CE : atmRow.PE;
                        if (!leg || !leg.contractId) return;

                        const depth = await window.nseApi.getContractDepthGroww(leg.contractId);
                        if (!depth || depth.bid <= 0 || depth.ask <= 0 || depth.ask <= depth.bid) return;

                        const bid = depth.bid;
                        const ask = depth.ask;
                        const bidQty = depth.bidQty || 0;
                        const askQty = depth.askQty || 0;
                        const ltp = leg.lastPrice || ((bid + ask) / 2);
                        const oiVal = leg.openInterest || 0;
                        const iv = leg.impliedVolatility || 0;

                        const spread = Math.round((ask - bid) * 100) / 100;
                        const midPrice = (bid + ask) / 2;
                        const spreadPct = midPrice > 0 ? (spread / midPrice) * 100 : 0;
                        const cashGap = Math.round(spread * lotSize);

                        const tick = bid < 250 ? 0.01 : 0.05;
                        const canStepInside = spread > (tick * 2.01);
                        const buyLimit = canStepInside ? Number((bid + tick).toFixed(2)) : bid;
                        const sellLimit = canStepInside ? Number((ask - tick).toFixed(2)) : ask;
                        const netSpreadPerShare = Math.max(0, Math.round((sellLimit - buyLimit) * 100) / 100);
                        const netGain = Math.round(netSpreadPerShare * lotSize);
                        const capitalReq = Math.round(buyLimit * lotSize);
                        const roi = capitalReq > 0 ? ((netGain / capitalReq) * 100) : 0;
                        const spotDistPct = ((atmRow.strikePrice - spot) / spot) * 100;

                        let rating = 'MODERATE';
                        let ratingColor = '#38bdf8';
                        let ratingBg = 'rgba(56, 189, 248, 0.15)';
                        if (cashGap >= 10000) {
                            rating = 'MEGA ALPHA';
                            ratingColor = '#f59e0b';
                            ratingBg = 'rgba(245, 158, 11, 0.2)';
                        } else if (cashGap >= 5000 && spreadPct >= 8) {
                            rating = 'HIGH ALPHA';
                            ratingColor = '#10b981';
                            ratingBg = 'rgba(16, 185, 129, 0.2)';
                        }

                        candidates.push({
                            symbol: sym,
                            type,
                            strike: atmRow.strikePrice,
                            spot,
                            spotDistPct,
                            lotSize,
                            ltp,
                            bid,
                            bidQty,
                            ask,
                            askQty,
                            tick,
                            spread,
                            spreadPct,
                            cashGap,
                            buyLimit,
                            sellLimit,
                            netGain,
                            capitalReq,
                            roi,
                            oi: oiVal,
                            iv,
                            expiry: oi.currentExpiry || (oi.expiryDates && oi.expiryDates[0]) || '',
                            rating,
                            ratingColor,
                            ratingBg
                        });
                    }));
                } catch (e) { }
            });

            await Promise.all(promises);
            completed += batch.length;
            const pct = Math.min(100, Math.round((completed / total) * 100));
            if (pBar) pBar.style.width = `${pct}%`;
            if (pText) pText.textContent = `${completed} / ${total} symbols (${pct}%)`;

            await new Promise(r => setTimeout(r, 60));
        }

        this.state.arbitrageCache = {
            candidates,
            status: 'idle',
            completed: true,
            lastScanTime: Date.now()
        };

        if (btn) {
            btn.disabled = false;
            btn.innerHTML = `<i class="fas fa-play"></i> Scan ATM Arbitrage`;
        }
        if (progCont) progCont.style.display = 'none';

        this.applyArbitrageFilters();
    },

    _renderArbitrageResults(list) {
        const container = document.getElementById('arb-results-container');
        if (!container) return;

        if (!list || list.length === 0) {
            container.innerHTML = `
                <div class="card glass" style="padding: 3rem; text-align: center; color: var(--text-muted);">
                    <i class="fas fa-filter" style="font-size: 2rem; margin-bottom: 0.75rem; opacity: 0.5;"></i>
                    <p style="font-size: 0.95rem; margin-bottom: 0.5rem; color: var(--text-bright);">No ATM contracts matching current filter criteria.</p>
                    <p style="font-size: 0.8rem;">Try lowering the Minimum Cash Gap threshold or selecting "All F&O Stocks".</p>
                </div>
            `;
            return;
        }

        container.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1rem; flex-wrap:wrap; gap:0.5rem">
                <span style="font-size:0.85rem; color:var(--text-muted)">
                    Showing <strong style="color:var(--text-bright)">${list.length}</strong> ATM Arbitrage Opportunities
                </span>
                <span style="font-size:0.75rem; color:var(--text-muted); background:rgba(255,255,255,0.05); padding:0.25rem 0.6rem; border-radius:6px">
                    Top Cash Spread: <strong style="color:#10b981">₹${list[0] ? list[0].cashGap.toLocaleString() : 0} / Lot</strong>
                </span>
            </div>

            <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr)); gap: 1rem;">
                ${list.map((c, idx) => {
                    const isCe = c.type === 'CE';
                    const typeColor = isCe ? '#10b981' : '#ef4444';
                    const typeBg = isCe ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)';
                    const distStr = (c.spotDistPct >= 0 ? '+' : '') + c.spotDistPct.toFixed(2) + '%';

                    return `
                        <div class="card glass" style="padding: 1.15rem; border-radius: 12px; border: 1px solid rgba(255,255,255,0.08); display: flex; flex-direction: column; justify-content: space-between; transition: transform 0.18s, border-color 0.18s;"
                             onmouseover="this.style.borderColor='rgba(245, 158, 11, 0.4)'; this.style.transform='translateY(-2px)';"
                             onmouseout="this.style.borderColor='rgba(255,255,255,0.08)'; this.style.transform='none';">
                            
                            <!-- Card Header -->
                            <div>
                                <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 0.6rem;">
                                    <div style="display: flex; align-items: center; gap: 0.5rem;">
                                        <div style="width: 24px; height: 24px; border-radius: 50%; background: rgba(245,158,11,0.2); color: #f59e0b; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 0.72rem;">
                                            #${idx + 1}
                                        </div>
                                        <div>
                                            <div style="font-weight: 800; font-size: 1rem; color: #f8fafc; display: flex; align-items: center; gap: 0.4rem;">
                                                ${c.symbol} ${c.strike} ${c.type}
                                                <span style="font-size: 0.62rem; padding: 0.12rem 0.4rem; border-radius: 4px; font-weight: 800; background: ${typeBg}; color: ${typeColor}; border: 1px solid ${typeColor}40;">
                                                    ATM ${c.type}
                                                </span>
                                            </div>
                                            <div style="font-size: 0.72rem; color: var(--text-muted); margin-top: 0.1rem;">
                                                Spot: <strong style="color: #f8fafc;">₹${c.spot.toLocaleString()}</strong> (${distStr} to ATM) • Lot: <strong style="color:#38bdf8">${c.lotSize.toLocaleString()}</strong>
                                            </div>
                                        </div>
                                    </div>

                                    <div style="text-align: right;">
                                        <span style="font-size: 0.65rem; padding: 0.2rem 0.5rem; border-radius: 6px; font-weight: 800; background: ${c.ratingBg}; color: ${c.ratingColor}; border: 1px solid ${c.ratingColor}50;">
                                            ${c.rating}
                                        </span>
                                    </div>
                                </div>

                                <!-- Bid-Ask Orderbook Pill -->
                                <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; background: rgba(15, 23, 42, 0.6); border: 1px solid rgba(255,255,255,0.06); border-radius: 8px; padding: 0.55rem 0.75rem; margin: 0.75rem 0; text-align: center;">
                                    <div>
                                        <div style="font-size: 0.65rem; color: var(--text-muted); text-transform: uppercase;">Best Bid</div>
                                        <div style="font-family: var(--font-mono); font-weight: 800; font-size: 0.95rem; color: #10b981; margin-top: 0.1rem;">₹${c.bid.toFixed(2)}</div>
                                        <div style="font-size: 0.62rem; color: var(--text-muted);">Qty: ${(c.bidQty || 0).toLocaleString()}</div>
                                    </div>
                                    <div style="border-left: 1px solid rgba(255,255,255,0.06); border-right: 1px solid rgba(255,255,255,0.06);">
                                        <div style="font-size: 0.65rem; color: var(--text-muted); text-transform: uppercase;">Spread Gap</div>
                                        <div style="font-family: var(--font-mono); font-weight: 800; font-size: 0.95rem; color: #f59e0b; margin-top: 0.1rem;">₹${c.spread.toFixed(2)}</div>
                                        <div style="font-size: 0.62rem; color: #f59e0b; opacity: 0.85;">(${c.spreadPct.toFixed(1)}%)</div>
                                    </div>
                                    <div>
                                        <div style="font-size: 0.65rem; color: var(--text-muted); text-transform: uppercase;">Best Ask</div>
                                        <div style="font-family: var(--font-mono); font-weight: 800; font-size: 0.95rem; color: #ef4444; margin-top: 0.1rem;">₹${c.ask.toFixed(2)}</div>
                                        <div style="font-size: 0.62rem; color: var(--text-muted);">Qty: ${(c.askQty || 0).toLocaleString()}</div>
                                    </div>
                                </div>

                                <!-- Big Cash Spread Potential Banner -->
                                <div style="display: flex; align-items: center; justify-content: space-between; background: linear-gradient(135deg, rgba(245, 158, 11, 0.12), rgba(16, 185, 129, 0.12)); border: 1px solid rgba(245, 158, 11, 0.3); border-radius: 8px; padding: 0.6rem 0.85rem; margin-bottom: 0.75rem;">
                                    <div>
                                        <div style="font-size: 0.65rem; color: #f8fafc; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">Gross Cash Spread / Lot</div>
                                        <div style="font-size: 0.68rem; color: var(--text-muted);">₹${c.spread.toFixed(2)} × ${c.lotSize} shares</div>
                                    </div>
                                    <div style="font-family: var(--font-mono); font-weight: 900; font-size: 1.15rem; color: #10b981;">
                                        +₹${c.cashGap.toLocaleString()}
                                    </div>
                                </div>

                                <!-- Arbitrage Execution Playbook -->
                                <div style="background: rgba(255, 255, 255, 0.02); border: 1px dashed rgba(255, 255, 255, 0.12); border-radius: 8px; padding: 0.6rem 0.75rem; margin-bottom: 0.85rem;">
                                    <div style="font-size: 0.68rem; font-weight: 800; color: #38bdf8; margin-bottom: 0.35rem; display: flex; align-items: center; gap: 0.35rem;">
                                        <i class="fas fa-lightbulb"></i> Market Maker Limit Arbitrage Playbook
                                    </div>
                                    <div style="font-size: 0.72rem; color: var(--text-muted); line-height: 1.45;">
                                        • Place Limit <strong style="color:#10b981">BUY @ ₹${c.buyLimit.toFixed(2)}</strong> (${c.buyLimit > c.bid ? `Bid + ₹${(c.tick || 0.05).toFixed(2)}` : 'at Best Bid'})<br>
                                        • Place Limit <strong style="color:#ef4444">SELL @ ₹${c.sellLimit.toFixed(2)}</strong> (${c.sellLimit < c.ask ? `Ask - ₹${(c.tick || 0.05).toFixed(2)}` : 'at Best Ask'})<br>
                                        • Target Spread Gain: <strong style="color:#10b981">₹${c.netGain.toLocaleString()} / Lot</strong> (ROI: <strong style="color:#38bdf8">${c.roi.toFixed(1)}%</strong>)
                                    </div>
                                </div>
                            </div>

                            <!-- Action Buttons -->
                            <div style="display: flex; gap: 0.5rem; margin-top: 0.35rem; border-top: 1px solid rgba(255,255,255,0.06); padding-top: 0.75rem;">
                                <button class="btn chart-action-btn" onclick="App.copyArbitragePlan('${c.symbol}', '${c.type}', ${c.strike}, ${c.spot}, ${c.bid}, ${c.ask}, ${c.spread}, ${c.lotSize}, ${c.cashGap}, ${c.netGain}, ${c.buyLimit}, ${c.sellLimit}, '${c.expiry}')"
                                        style="flex: 1; background: rgba(56, 189, 248, 0.15); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.3); font-size: 0.75rem; padding: 0.45rem 0.6rem; border-radius: 6px; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 0.35rem;">
                                    <i class="fas fa-copy"></i> Copy Plan
                                </button>
                                <button class="btn chart-action-btn" onclick="App.showOptionChain('${c.symbol}', '${c.expiry}')"
                                        style="flex: 1; background: rgba(255, 255, 255, 0.05); color: var(--text-bright); border: 1px solid rgba(255, 255, 255, 0.1); font-size: 0.75rem; padding: 0.45rem 0.6rem; border-radius: 6px; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 0.35rem;">
                                    <i class="fas fa-stream"></i> Option Chain
                                </button>
                                <button class="btn chart-action-btn" onclick="App.shareArbitrageSignal('${c.symbol}', '${c.type}', ${c.strike}, ${c.spot}, ${c.bid}, ${c.ask}, ${c.spread}, ${c.lotSize}, ${c.cashGap}, ${c.netGain}, ${c.buyLimit}, ${c.sellLimit}, '${c.expiry}')"
                                        style="background: rgba(16, 185, 129, 0.15); color: #10b981; border: 1px solid rgba(16, 185, 129, 0.3); font-size: 0.75rem; padding: 0.45rem 0.6rem; border-radius: 6px; cursor: pointer;">
                                    <i class="fas fa-share-alt"></i>
                                </button>
                            </div>
                        </div>
                    `;
                }).join('')}
            </div>
        `;
    },

    copyArbitragePlan(symbol, type, strike, spot, bid, ask, spread, lotSize, cashGap, netGain, buyLimit, sellLimit, expiry) {
        const text = [
            `⚡ DESTRADE ATM SPREAD ARBITRAGE PLAN`,
            `══════════════════════════════════════`,
            `Contract: ${symbol} ${strike} ${type} (ATM ${type === 'CE' ? 'Call' : 'Put'})`,
            `Underlying Spot: ₹${spot.toLocaleString()} (Expiry: ${expiry || 'Near Month'})`,
            `Lot Size: ${lotSize.toLocaleString()} shares`,
            ``,
            `📊 LIQUIDITY ORDERBOOK GAP`,
            `Best Bid: ₹${bid.toFixed(2)}`,
            `Best Ask: ₹${ask.toFixed(2)}`,
            `Spread: ₹${spread.toFixed(2)} (${((spread / ((bid + ask) / 2)) * 100).toFixed(1)}%)`,
            `💰 Gross Cash Spread: ₹${cashGap.toLocaleString()} per lot`,
            ``,
            `🎯 ARBITRAGE EXECUTION PLAYBOOK`,
            `1. Place Limit BUY @ ₹${buyLimit.toFixed(2)} (Bid + 1 tick)`,
            `2. Place Limit SELL @ ₹${sellLimit.toFixed(2)} (Ask - 1 tick)`,
            `• Expected Net Spread: ₹${(sellLimit - buyLimit).toFixed(2)} / share`,
            `• Target Net Gain: ₹${netGain.toLocaleString()} / Lot`,
            `• Est. Capital Outlay: ₹${Math.round(buyLimit * lotSize).toLocaleString()}`,
            ``,
            `Scanned via Destrade Terminal`
        ].join('\n');

        if (navigator.clipboard) {
            navigator.clipboard.writeText(text).then(() => {
                alert(`✅ Arbitrage Plan for ${symbol} ${strike} ${type} copied to clipboard!\n\nTarget Net Gain: ₹${netGain.toLocaleString()} / Lot`);
            }).catch(() => {
                prompt('Copy Arbitrage Plan:', text);
            });
        } else {
            prompt('Copy Arbitrage Plan:', text);
        }
    },

    async shareArbitrageSignal(symbol, type, strike, spot, bid, ask, spread, lotSize, cashGap, netGain, buyLimit, sellLimit, expiry) {
        const text = [
            `⚡ DESTRADE ATM SPREAD ARBITRAGE`,
            `Symbol: ${symbol} ${strike} ${type} (ATM)`,
            `Spot: ₹${spot.toLocaleString()} | Lot: ${lotSize.toLocaleString()}`,
            `Bid: ₹${bid.toFixed(2)} • Ask: ₹${ask.toFixed(2)} (Gap: ₹${spread.toFixed(2)})`,
            `💰 Gross Spread: ₹${cashGap.toLocaleString()} / Lot`,
            `🎯 Plan: Buy @ ₹${buyLimit.toFixed(2)} / Sell @ ₹${sellLimit.toFixed(2)} => Net Gain: ₹${netGain.toLocaleString()}`,
            `Scanned via Destrade Terminal`
        ].join('\n');

        if (navigator.share) {
            try {
                await navigator.share({ title: `${symbol} Arbitrage Opportunity`, text });
                return;
            } catch (e) { }
        }
        this.copyArbitragePlan(symbol, type, strike, spot, bid, ask, spread, lotSize, cashGap, netGain, buyLimit, sellLimit, expiry);
    },


    async _renderOIGauge(containerId, symbol) {
        const c = document.getElementById(containerId);
        const oi = await window.nseApi.getOIClock(symbol);
        if (!oi) { c.innerHTML = '<p style="color:var(--text-muted)">Data unavailable</p>'; return; }

        const total = oi.totalCEOI + oi.totalPEOI || 1;
        const cePercent = ((oi.totalCEOI / total) * 100).toFixed(0);
        const pePercent = ((oi.totalPEOI / total) * 100).toFixed(0);
        const sentColor = oi.sentiment === 'BULLISH' ? 'var(--up)' : oi.sentiment === 'BEARISH' ? 'var(--down)' : 'var(--amber)';
        const sentClass = oi.sentiment === 'BULLISH' ? 'tag-bullish' : oi.sentiment === 'BEARISH' ? 'tag-bearish' : 'tag-neutral';
        const summary = window.nseApi.getMarketAnalysisAndRecommendation(oi, symbol);

        c.innerHTML = `
            <h3 style="margin-bottom:1.5rem;color:var(--text-bright)">${symbol}</h3>
            <div class="oi-gauge" style="background:conic-gradient(var(--down) 0% ${cePercent}%, var(--up) ${cePercent}% 100%)">
                <div class="oi-gauge-inner">
                    <div class="oi-gauge-value" style="color:${sentColor}">${oi.pcr}</div>
                    <div class="oi-gauge-label">PCR</div>
                </div>
            </div>
            <div style="display:flex;justify-content:center;gap:2rem;margin-bottom:1rem;font-size:0.75rem">
                <span><span class="down">●</span> CE: ${cePercent}%</span>
                <span><span class="up">●</span> PE: ${pePercent}%</span>
            </div>
            <span class="tag ${sentClass}">${oi.sentiment}</span>
            <div class="oi-stats" style="margin-top:2rem">
                <div class="oi-stat"><div class="oi-stat-label">Max CE OI</div><div class="oi-stat-value">${oi.maxCEStrike}</div></div>
                <div class="oi-stat"><div class="oi-stat-label">Max PE OI</div><div class="oi-stat-value">${oi.maxPEStrike}</div></div>
                <div class="oi-stat"><div class="oi-stat-label">Max Pain</div><div class="oi-stat-value up">${oi.maxPainStrike}</div></div>
            </div>

            <!-- Option Chain Analysis Card -->
            ${summary ? `
            <div class="ai-advisor-card glass" style="margin-top:2rem; padding:1.25rem; border:1px solid rgba(99, 102, 241, 0.3); background:rgba(15, 23, 42, 0.6); border-radius:12px; text-align:left;">
                <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:1.25rem; flex-wrap:wrap; gap:0.5rem">
                    <div style="display:flex; align-items:center; gap:0.5rem">
                        <i class="fas fa-brain" style="color:var(--primary); font-size:1.2rem"></i>
                        <b style="font-size:1rem; letter-spacing:0.05em; color:var(--text-bright)">QUANTITATIVE MARKET ANALYSIS</b>
                    </div>
                    <div style="display:inline-flex; align-items:center; justify-content:center; gap:0.35rem; background:${summary.biasColor}18; border:1.5px solid ${summary.biasColor}; color:${summary.biasColor}; padding:0.35rem 0.85rem; border-radius:20px; font-weight:800; font-size:0.82rem; white-space:nowrap; box-shadow:0 0 12px ${summary.biasColor}30; width:fit-content;">
                        <i class="fas ${parseFloat(summary.pcr) >= 1.0 ? 'fa-arrow-trend-up' : 'fa-arrow-trend-down'}" style="font-size:0.75rem"></i> ${summary.marketType} (${summary.confidence})
                    </div>
                </div>

                <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap:1rem; margin-bottom:1.25rem;">
                    <div style="background:rgba(0,0,0,0.25); padding:0.85rem; border-radius:8px; border:1px solid rgba(255,255,255,0.05)">
                        <div style="font-size:0.7rem; color:var(--text-muted); text-transform:uppercase; margin-bottom:0.5rem; font-weight:700">Context & PCR</div>
                        <div style="display:flex; justify-content:space-between; margin-bottom:0.3rem"><span style="font-size:0.8rem; color:var(--text-muted)">Spot Price</span><span class="mono" style="font-size:0.85rem; color:var(--text-bright); font-weight:600">₹${summary.spot}</span></div>
                        <div style="display:flex; justify-content:space-between; margin-bottom:0.3rem"><span style="font-size:0.8rem; color:var(--text-muted)">PCR Sentiment</span><span class="mono" style="font-size:0.85rem; color:${summary.biasColor}; font-weight:bold">${summary.pcr}</span></div>
                        <div style="display:flex; justify-content:space-between; margin-bottom:0.3rem"><span style="font-size:0.8rem; color:var(--text-muted)">Max Pain</span><span class="mono" style="font-size:0.85rem; color:var(--text-bright)">${summary.maxPain}</span></div>
                        <div style="display:flex; justify-content:space-between;"><span style="font-size:0.8rem; color:var(--text-muted)">Pain Distance</span><span class="mono" style="font-size:0.8rem; color:${parseFloat(summary.maxPainDiff) >= 0 ? 'var(--up)' : 'var(--down)'}">${parseFloat(summary.maxPainDiff) > 0 ? '+' : ''}${summary.maxPainDiff} pts</span></div>
                    </div>

                    <div style="background:rgba(0,0,0,0.25); padding:0.85rem; border-radius:8px; border:1px solid rgba(255,255,255,0.05)">
                        <div style="font-size:0.7rem; color:var(--text-muted); text-transform:uppercase; margin-bottom:0.5rem; font-weight:700">Key Levels (OI)</div>
                        <div style="display:flex; justify-content:space-between; margin-bottom:0.3rem"><span style="font-size:0.8rem; color:var(--text-muted)">Max Support</span><span class="mono" style="font-size:0.85rem; color:var(--up); font-weight:bold">${summary.strongSupport}</span></div>
                        <div style="display:flex; justify-content:space-between; margin-bottom:0.3rem"><span style="font-size:0.8rem; color:var(--text-muted)">Max Resistance</span><span class="mono" style="font-size:0.85rem; color:var(--down); font-weight:bold">${summary.strongResistance}</span></div>
                        <div style="display:flex; justify-content:space-between;"><span style="font-size:0.8rem; color:var(--text-muted)">Expected Range</span><span class="mono" style="font-size:0.8rem; color:var(--text-bright)">${summary.marketRange}</span></div>
                    </div>

                    <div style="background:rgba(0,0,0,0.25); padding:0.85rem; border-radius:8px; border:1px solid rgba(255,255,255,0.05)">
                        <div style="font-size:0.7rem; color:var(--text-muted); text-transform:uppercase; margin-bottom:0.5rem; font-weight:700">Intraday Build-up</div>
                        <div style="display:flex; justify-content:space-between; margin-bottom:0.3rem"><span style="font-size:0.8rem; color:var(--text-muted)">PE Build-up</span><span class="mono" style="font-size:0.85rem; color:var(--up); font-weight:600">${summary.supportBuilding}</span></div>
                        <div style="display:flex; justify-content:space-between; margin-bottom:0.3rem"><span style="font-size:0.8rem; color:var(--text-muted)">CE Build-up</span><span class="mono" style="font-size:0.85rem; color:var(--down); font-weight:600">${summary.resistanceBuilding}</span></div>
                        <div style="display:flex; justify-content:space-between;"><span style="font-size:0.8rem; color:var(--text-muted)">Lot Size</span><span class="mono" style="font-size:0.8rem; color:var(--text-bright)">${summary.lotSize}</span></div>
                    </div>
                </div>

                <div style="background:rgba(99, 102, 241, 0.12); border: 1px solid rgba(99, 102, 241, 0.35); padding:1.1rem; border-radius:10px; display:flex; flex-direction:column; gap:0.5rem">
                    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem">
                        <div style="font-size:0.75rem; color:var(--primary); text-transform:uppercase; font-weight:800; letter-spacing:0.05em"><i class="fas fa-bolt"></i> RECOMMENDED TRADE SETUP</div>
                        <div style="font-size:0.75rem; color:var(--text-muted)">Target: <b style="color:var(--up)">${summary.target}</b> | StopLoss: <b style="color:var(--down)">${summary.stopLoss}</b></div>
                    </div>
                    <div class="mono" style="font-size:1.1rem; color:var(--text-bright); font-weight:800">${summary.tradeAction}</div>
                    <div style="font-size:0.8rem; color:var(--text-muted); line-height:1.4">${summary.tradeDetails}</div>
                </div>
            </div>
            ` : ''}
        `;
    },

    // ===== MARKET DISCOVERY (Unified) =====
    renderDiscovery() {
        const content = document.getElementById('discovery-content');
        if (!content) return;
        if (this.state.discoveryMode === 'screener') this.renderScreener(content);
        else this.renderAnalysis(content);

        document.querySelectorAll('.mode-tab').forEach(t => {
            t.classList.toggle('active', t.dataset.mode === this.state.discoveryMode);
        });
    },

    switchDiscoveryMode(mode) {
        this.state.discoveryMode = mode;
        this.renderDiscovery();
    },

    async renderScreener(mountPoint) {
        const c = mountPoint || document.getElementById('discovery-content');
        if (!c) return;

        c.innerHTML = `
            <div class="screener-tabs">
                ${['longBuildup', 'shortBuildup', 'high52w', 'low52w', 'volShockers', 'priceSurges'].map(t => `
                    <button class="screener-tab ${this.state.screenerTab === t ? 'active' : ''}" onclick="App.switchScreenerTab('${t}')">${t.replace(/([A-Z])/g, ' $1').replace('vol', 'Volume')}</button>
                `).join('')}
            </div>
            <div class="card glass" style="padding:0;overflow:auto;max-height:calc(100vh - 300px)">
                <table class="pro-table">
                    <thead>
                        <tr>
                            <th onclick="App.setScreenerSort('symbol')">Symbol ${this._getSortIcon('symbol')}</th>
                            <th onclick="App.setScreenerSort('price')">Price ${this._getSortIcon('price')}</th>
                            <th onclick="App.setScreenerSort('pChange')">Chg % ${this._getSortIcon('pChange')}</th>
                            <th onclick="App.setScreenerSort('volume')">Vol ${this._getSortIcon('volume')}</th>
                            <th onclick="App.setScreenerSort('oiChange')">OI Chg ${this._getSortIcon('oiChange')}</th>
                            <th onclick="App.setScreenerSort('oiValue')">OI Val ${this._getSortIcon('oiValue')}</th>
                            <th>Signal</th>
                        </tr>
                    </thead>
                    <tbody id="screener-body"></tbody>
                </table>
            </div>
        `;
        const data = await window.nseApi.getScreenerData();
        this._renderScreenerTable(data[this.state.screenerTab] || []);
    },

    switchScreenerTab(tab) {
        this.state.screenerTab = tab;
        this.renderDiscovery();
    },

    setScreenerSort(key) {
        if (this.state.screenerSort.key === key) this.state.screenerSort.dir = this.state.screenerSort.dir === 'asc' ? 'desc' : 'asc';
        else { this.state.screenerSort.key = key; this.state.screenerSort.dir = 'desc'; }
        this.renderDiscovery();
    },

    _getSortIcon(key, isAnalysis = false) {
        const sort = isAnalysis ? this.state.analysisSort : this.state.screenerSort;
        if (sort.key !== key) return '<i class="fas fa-sort" style="opacity:0.3"></i>';
        return sort.dir === 'asc' ? '<i class="fas fa-sort-up"></i>' : '<i class="fas fa-sort-down"></i>';
    },

    _renderScreenerTable(stocks) {
        const body = document.getElementById('screener-body');
        if (!body) return;
        const sorted = [...stocks].sort((a, b) => {
            const { key, dir } = this.state.screenerSort;
            if (typeof a[key] === 'string') return dir === 'asc' ? a[key].localeCompare(b[key]) : b[key].localeCompare(a[key]);
            return dir === 'asc' ? a[key] - b[key] : b[key] - a[key];
        });

        body.innerHTML = sorted.map(s => `
            <tr data-symbol="${s.symbol}">
                <td onclick="App.showSymbolOverview('${s.symbol}')">
                    <div style="display:flex; align-items:center; gap:0.5rem">
                        <b>${s.symbol}</b>
                        <i class="fas fa-stream" style="font-size:0.75rem; color:var(--primary); cursor:pointer; opacity:0.6" onclick="event.stopPropagation(); App.showOptionChain('${s.symbol}')" title="Option Chain"></i>
                    </div>
                </td>
                <td class="mono">₹${s.price.toLocaleString()}</td>
                <td class="mono ${s.pChange >= 0 ? 'up' : 'down'}">${s.pChange.toFixed(2)}%</td>
                <td class="mono">${this.formatNumber(s.volume)}</td>
                <td class="mono ${s.oiChange >= 0 ? 'up' : 'down'}">${s.oiChange.toFixed(1)}%</td>
                <td class="mono">${this.formatNumber(s.oiValue)}</td>
                <td><span class="tag ${s.tag.includes('Long Buildup') || s.tag.includes('Short Covering') ? 'tag-bullish' : s.tag === 'Neutral' ? 'tag-neutral' : 'tag-bearish'}">${s.tag}</span></td>
            </tr>
        `).join('');
    },

    formatNumber(num) {
        if (!num || num === 0) return '0';
        const abs = Math.abs(num);
        const sign = num < 0 ? '-' : '';
        let res = abs.toString();

        if (abs >= 10000000) res = (abs / 10000000).toFixed(2) + 'Cr';
        else if (abs >= 100000) res = (abs / 100000).toFixed(2) + 'L';
        else if (abs >= 1000) res = (abs / 1000).toFixed(1) + 'K';

        return sign + res;
    },

    // ===== SECTORS =====
    async renderSectors() {
        const view = document.getElementById('view-sectors');
        if (!view) return;
        const sectors = await window.nseApi.getSectors();
        view.innerHTML = `
            <div class="view-header">
                <div class="view-title"><i class="fas fa-layer-group"></i> Sector Scope</div>
                <button class="back-btn" onclick="App.switchView('dashboard')"><i class="fas fa-arrow-left"></i> Back</button>
            </div>
            <div class="sector-grid">
                ${sectors.map(s => `
                    <div class="sector-card ${s.change >= 0 ? 'positive' : 'negative'}" onclick="App.showSectorStocks('${s.name}')">
                        <div class="sector-name">${s.label}</div>
                        <div class="sector-change ${s.change >= 0 ? 'up' : 'down'}">${s.change >= 0 ? '+' : ''}${s.change.toFixed(2)}%</div>
                        <div class="sector-price">₹${s.price.toLocaleString()}</div>
                    </div>
                `).join('')}
            </div>
        `;
    },

    async showSectorStocks(sector) {
        this.state.activeSector = sector;
        this.state.discoveryMode = 'analysis';
        this.switchView('discovery');
    },

    async renderAnalysis(mountPoint) {
        const c = mountPoint || document.getElementById('discovery-content');
        if (!c) return;

        const sector = this.state.activeSector;

        c.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:1rem;gap:1rem">
                <div class="view-subtitle" style="font-size: 0.9rem; color: var(--primary); font-weight: 800;">
                    ${sector ? `<i class="fas fa-layer-group"></i> ${sector} Scope` : `<i class="fas fa-brain"></i> OI Interpretation`}
                    ${sector ? `<button class="close-btn" style="font-size:0.6rem; margin-left:0.5rem" onclick="App.clearActiveSector()">✕ Clear</button>` : ''}
                </div>
                <div class="screener-tabs" style="margin:0;flex:1;max-width:500px">
                    ${['ALL', 'Long Buildup', 'Short Buildup', 'Short Covering', 'Long Unwinding', 'Neutral'].map(t => `
                        <button class="screener-tab ${this.state.analysisBuildup === t ? 'active' : ''}" onclick="App.setAnalysisBuildup('${t}')">${t.replace(' Buildup', '')}</button>
                    `).join('')}
                </div>
                <div class="global-search glass" style="max-width:200px;margin:0">
                    <i class="fas fa-search"></i>
                    <input type="text" placeholder="Filter symbol..." id="analysis-search-input" value="${this.state.analysisSearch}" oninput="App.handleAnalysisSearch(this.value)">
                </div>
            </div>
            <div class="card glass" style="padding:0;overflow:auto;max-height:calc(100vh - 300px)">
                <table class="pro-table">
                    <thead>
                        <tr>
                            <th onclick="App.setAnalysisSort('symbol')">Symbol ${this._getSortIcon('symbol', true)}</th>
                            <th onclick="App.setAnalysisSort('price')">Price ${this._getSortIcon('price', true)}</th>
                            <th onclick="App.setAnalysisSort('pChange')">Chg % ${this._getSortIcon('pChange', true)}</th>
                            <th onclick="App.setAnalysisSort('volume')">Vol ${this._getSortIcon('volume', true)}</th>
                            <th onclick="App.setAnalysisSort('oiChange')">OI Chg % ${this._getSortIcon('oiChange', true)}</th>
                            <th onclick="App.setAnalysisSort('oiValue')">OI Val ${this._getSortIcon('oiValue', true)}</th>
                            <th>Sentiment</th>
                        </tr>
                    </thead>
                    <tbody id="analysis-body"></tbody>
                </table>
            </div>
        `;
        this.renderAnalysisList();
    },

    clearActiveSector() {
        this.state.activeSector = null;
        this.renderDiscovery();
    },

    handleAnalysisSearch(val) {
        this.state.analysisSearch = val.toUpperCase();
        this.renderAnalysisList();
    },

    async renderAnalysisList() {
        const data = await window.nseApi.getScreenerData();
        let list = data.all || [];
        if (this.state.activeSector) {
            const sh = this.state.activeSector.replace('NIFTY ', '');
            const components = this.state.sectorMapping[this.state.activeSector] || this.state.sectorMapping[sh] || [];
            list = list.filter(s => components.includes(s.symbol));
        }
        this._renderAnalysisTable(list);
    },

    setAnalysisBuildup(val) {
        this.state.analysisBuildup = val;
        this.renderDiscovery();
    },

    _renderAnalysisTable(data) {
        const body = document.getElementById('analysis-body');
        if (!body) return;
        const { key, dir } = this.state.analysisSort;
        const search = this.state.analysisSearch;
        const buildup = this.state.analysisBuildup;

        const filtered = data.filter(s => {
            const matchSearch = s.symbol.includes(search);
            const matchBuildup = buildup === 'ALL' || s.tag === buildup;
            return matchSearch && matchBuildup;
        });

        const sorted = [...filtered].sort((a, b) => {
            if (typeof a[key] === 'string') return dir === 'asc' ? a[key].localeCompare(b[key]) : b[key].localeCompare(a[key]);
            return dir === 'asc' ? a[key] - b[key] : b[key] - a[key];
        });

        body.innerHTML = sorted.map(s => `
            <tr data-symbol="${s.symbol}">
                <td onclick="App.showSymbolOverview('${s.symbol}')">
                    <div style="display:flex; align-items:center; gap:0.5rem">
                        <b>${s.symbol}</b>
                        <i class="fas fa-stream" style="font-size:0.75rem; color:var(--primary); cursor:pointer; opacity:0.6" onclick="event.stopPropagation(); App.showOptionChain('${s.symbol}')" title="Option Chain"></i>
                    </div>
                </td>
                <td class="mono">₹${s.price.toLocaleString()}</td>
                <td class="mono ${s.pChange >= 0 ? 'up' : 'down'}">${s.pChange.toFixed(2)}%</td>
                <td class="mono">${this.formatNumber(s.volume)}</td>
                <td class="mono ${s.oiChange >= 0 ? 'up' : 'down'}">${s.oiChange.toFixed(1)}%</td>
                <td class="mono">${this.formatNumber(s.oiValue)}</td>
                <td><span class="tag ${s.tag.includes('Long Buildup') || s.tag.includes('Short Covering') ? 'tag-bullish' : s.tag === 'Neutral' ? 'tag-neutral' : 'tag-bearish'}">${s.tag}</span></td>
            </tr>
        `).join('');
    },

    setAnalysisSort(key) {
        if (this.state.analysisSort.key === key) this.state.analysisSort.dir = this.state.analysisSort.dir === 'asc' ? 'desc' : 'asc';
        else { this.state.analysisSort.key = key; this.state.analysisSort.dir = 'desc'; }
        this.renderDiscovery();
    },

    // ===== SCRIPT MANAGER (Pool) =====
    showScriptManager() {
        const modal = document.getElementById('script-manager-modal');
        if (modal) { this.renderScriptList(); modal.classList.add('active'); }
    },

    renderScriptList(filter = '') {
        const container = document.getElementById('script-list-container');
        if (!container) return;
        const activeBatch = JSON.parse(localStorage.getItem('destrade_active_scripts') || '[]');
        const symbols = window.nseApi.fnoSymbols || [];
        const filtered = symbols.filter(s => s.includes(filter.toUpperCase())).sort();
        container.innerHTML = filtered.map(s => `
            <div class="script-toggle-item ${activeBatch.includes(s) ? 'active' : ''}" onclick="App.toggleScriptInPool('${s}')">
                <span>${s}</span>
                <i class="fas ${activeBatch.includes(s) ? 'fa-check-circle' : 'fa-circle'}"></i>
            </div>
        `).join('');
    },

    toggleScriptInPool(symbol) {
        let batch = JSON.parse(localStorage.getItem('destrade_active_scripts') || '[]');
        batch = batch.includes(symbol) ? batch.filter(s => s !== symbol) : [...batch, symbol];
        localStorage.setItem('destrade_active_scripts', JSON.stringify(batch));
        this.renderScriptList(document.getElementById('script-manager-search')?.value || '');
    },

    toggleAllScripts(selectAll) {
        const batch = selectAll ? (window.nseApi.fnoSymbols || []) : [];
        localStorage.setItem('destrade_active_scripts', JSON.stringify(batch));
        this.renderScriptList();
    },

    closeScriptManager() {
        document.getElementById('script-manager-modal').classList.remove('active');
        this.fetchData();
    },

    // ===== INTRADAY SNAPSHOT HEARTBEAT =====
    startIntradayHearts() {
        this.runIntradaySnapshot();
        const delay = (5 - (new Date().getMinutes() % 5)) * 60000;
        setTimeout(() => {
            this.runIntradaySnapshot();
            setInterval(() => this.runIntradaySnapshot(), 300000);
        }, delay);
    },

    async runIntradaySnapshot() {
        if (!window.db) return;
        const now = new Date();
        const today = now.toISOString().split('T')[0];
        const timeKey = now.getHours().toString().padStart(2, '0') + ':' + (Math.floor(now.getMinutes() / 5) * 5).toString().padStart(2, '0');

        const meta = await db.ref('intraday_meta').once('value');
        if (meta.val()?.date !== today) {
            await db.ref('intraday').set(null);
            await db.ref('intraday_meta').set({ date: today });
        }

        const data = await window.nseApi.getScreenerData();
        const all = data.all || [];
        const updates = {};
        all.forEach(s => {
            updates[`intraday/${s.symbol}/${timeKey}`] = { price: s.price, vol: s.volume, oi: s.oiValue, time: timeKey };
        });
        await db.ref().update(updates);
    },

};

window.App = App;

if (document.readyState === 'complete' || document.readyState === 'interactive') {
    setTimeout(() => App.init(), 1);
} else {
    document.addEventListener('DOMContentLoaded', () => App.init());
}
