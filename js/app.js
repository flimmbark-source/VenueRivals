/* ============================================
   VENUE RIVALS - App Controller
   Screen management, game loop, UI binding,
   guest phase, buy phase, animation
   ============================================ */

(function () {
    'use strict';

    // === State ===
    let gameState = null;
    let selectedVenueType = null;
    let currentScreen = 'title';
    let animLoopId = null;
    let animLoopTimeoutId = null;
    let aiTimerId = null;
    let currentMarket = null;
    let tooltipEl = null;
    let iconTooltipEl = null;
    let guestAbilityPopupEl = null;
    let guestAbilityPopupBackdropEl = null;
    let loadoutState = null;
    let selectedGridGuest = null;
    // Targeting mode: when an ability needs the player to pick a target guest
    // { source, abilitySource (the selectedGuest that activated the ability), validTargets [{index, guestId}], abilityName }
    let targetingMode = null;
    // cache the last rendered guest detail to avoid unnecessary refreshes
    let _lastGuestDetailKey = null;
    let multiplayerSession = null;
    let multiplayerMode = 'single';
    let multiplayerRole = 'host';
    let waitingPopupEl = null;
    let waitingPopupBackdropEl = null;
    let pendingHostMatchConfig = null;
    const revealDoorIntel = { player: null, rival: null };
    const venueActors = { player: new Map(), rival: new Map() };
    const venueGeometryCache = {
        player: { dirty: true, bounds: { width: 280, height: 150 }, entryDoor: { x: 260.4, y: 12 }, exitDoor: { x: 14, y: 14 } },
        rival: { dirty: true, bounds: { width: 280, height: 150 }, entryDoor: { x: 260.4, y: 132 }, exitDoor: { x: 14, y: 14 } },
    };
    let venueGeometryObserver = null;
    let actorAnimFrameId = null;
    let actorLoopLastTs = 0;
    let actorDeltaAccumulatorMs = 0;
    let activePartyView = 'player';
    let swipeStartX = null;
    let playerFlashWindowInstanceId = null;
    let venueBackgroundPreloadImage = null;
    let performanceRuntime = null;
    let spriteWarmupQueue = [];
    let warmupTimerId = null;
    let lastAnimFrameTs = 0;
    let roundActionLog = [];
    let actionLogPopupEl = null;
    let closeDoorPayoutSequenceActive = false;
    let closeDoorPayoutSequencePendingDoneCheck = false;
    let roundScoringBonusSequenceActive = false;
    let suppressNextArrivingRemap = false;
    let shopInspectMode = false;
    const houseRenderCacheKeys = { player: '', rival: '' };
    const hudDeltaSnapshot = {
        player: { heat: null, money: null, points: null },
        rival: { heat: null, money: null, points: null },
    };
    const hudNodeCache = {
        roundNum: null,
        roundTotal: null,
        phase: null,
        playerPts: null,
        playerMoney: null,
        rivalPts: null,
        rivalMoney: null,
        playerHeatText: null,
        rivalHeatText: null,
        playerHeatFill: null,
        rivalHeatFill: null,
        playerStatus: null,
        rivalStatus: null,
        playerDoor: null,
        playerDoorCard: null,
        playerExit: null,
        playerExitCard: null,
    };
    let lastPresentationSyncKey = '';
    const heatBarClassSnapshot = { player: '', rival: '' };
    const abilityOverflowTimers = new WeakMap();

    const presentationBus = window.Presentation?.createEventBus?.() || { on() {}, emit() {} };
    const presentationEvents = window.Presentation?.EVENTS || {};
    let presentationState = window.Presentation?.derivePresentationState?.({}) || {
        heatBand: 'calm',
        momentType: 'idle',
        pressure: 'none',
        venueMood: 'neutral',
        rivalThreat: 'low',
    };
    let presentationMomentHint = null;
    let presentationMomentTimerId = null;

    const rendererEffectEvents = [
        presentationEvents.RARE_GUEST_ADMITTED,
        presentationEvents.RIVAL_SPIKE,
        presentationEvents.ROUND_BANKED,
        presentationEvents.ROUND_BUST,
        presentationEvents.ABILITY_USED,
    ].filter(Boolean);
    rendererEffectEvents.forEach((eventName) => {
        presentationBus.on(eventName, (payload) => {
            Renderer.triggerGameEffect?.(eventName, payload);
        });
    });

    const VENUE_BACKGROUND_IMAGE_SRC = 'css/public/Venue1.png';
    // Landmarks painted into Venue1.png, in the image's own pixel space.
    // The scene draws it with `background-size: cover`, so these are mapped through
    // mapVenueImageRect() to land on the same spot at any scene size.
    const VENUE_BG_SIZE = { width: 1024, height: 1536 };
    const VENUE_BG_DANCE_SIGN = { x: 388, y: 524, width: 242, height: 64 };
    const VENUE_BG_DANCE_FLOOR = { x: 262, y: 676, width: 476, height: 140 };
    const VENUE_BG_DANCE_STAGE = { x: 236, y: 512, width: 552, height: 330 };
    const DANCE_PARTY_MS = 8000;
    const DANCE_CONFETTI_COLORS = ['#ff5cf0', '#7bf5ff', '#ffe066', '#9dff7b', '#c34cff', '#ff8a5c'];
    const DANCE_NOTE_SYMBOLS = ['♪', '♫', '♬'];
    const danceParty = { player: 0, rival: 0 }; // performance.now() timestamp the party ends at
    const ACTOR_BASE_STEP_MS = 50;
    const ACTOR_MAX_STEP_FPS = 30;
    const ACTOR_STEP_MS = 1000 / ACTOR_MAX_STEP_FPS;
    const ACTOR_MIN_SPEED = 0.65;
    const ACTOR_DISTANCE_SPEED_FACTOR = 0.065;
    const ACTOR_MAX_SPEED = 4.2;
    const ACTOR_IDLE_SKIP_FRAMES = 5;
    const ACTOR_OFFSCREEN_SKIP_FRAMES = 8;
    const ACTOR_HEAVY_SCENE_THRESHOLD = 12;
    const ARRIVING_ACTOR_WAIT_MS = 1000;

    // === Pixel Sprite Generator (Multi-frame) ===
    // Generates 4-frame sprite sheets: idle0, idle1, walk0, walk1.
    // Each frame is 12x16 pixels at 2x scale (24x32 rendered).
    // Cached as a single horizontal strip data URL per guest.
    const _spriteCache = {};
    const SPRITE_W = 12;
    const SPRITE_H = 16;
    const SPRITE_SCALE = 2.7;
    const SPRITE_FRAMES = 4; // idle0, idle1, walk0, walk1

    const SKIN = {
        light:  '#f5d6b8',
        medium: '#e8c49a',
        tan:    '#d4a574',
        brown:  '#a67c52',
        dark:   '#6b4226',
    };
    function skinShade(base, amt) {
        // darken a hex color for shadow detail
        const n = parseInt(base.slice(1), 16);
        const r = Math.max(0, ((n>>16)&0xff) - amt);
        const g = Math.max(0, ((n>>8)&0xff) - amt);
        const b = Math.max(0, (n&0xff) - amt);
        return `rgb(${r},${g},${b})`;
    }
    function colorShade(hex, amt) {
        if (hex.startsWith('rgb')) return hex;
        const n = parseInt(hex.slice(1), 16);
        const r = Math.max(0, Math.min(255, ((n>>16)&0xff) + amt));
        const g = Math.max(0, Math.min(255, ((n>>8)&0xff) + amt));
        const b = Math.max(0, Math.min(255, (n&0xff) + amt));
        return `rgb(${r},${g},${b})`;
    }

    const HAIR_COLORS = {
        black:  '#1a1a2e', brown:  '#5c3a1e', blonde: '#e8c44c',
        red:    '#b83c28', white:  '#d8d8e8', blue:   '#4488cc',
        purple: '#8844aa', green:  '#44aa66', pink:   '#e866aa',
        orange: '#e88833', silver: '#aaaacc',
    };

    // Blueprint: { skin, hair, hairColor, shirt, pants, shoes, items[] }
    // hair:  'short','spiky','long','slick','bald','mohawk','cap','tophat','hood','bandana','beanie','ponytail','afro','pigtails'
    // items: 'glasses','shades','monocle','mask','scar',
    //        'bowtie','tie','chain','badge','earring',
    //        'scarf','bag','backpack','camera','clipboard','headphones',
    //        'cape','vest','apron','holster','cane','crown','gloves','bandolier'
    const GUEST_SPRITES = {
        // === NEUTRAL / MAIN FLOOR ===
        // No-ability: unchanged
        familiarFace:    { skin:'light',  hair:'short',    hairColor:'brown',  shirt:'#7788aa', pants:'#445566', shoes:'#333344', items:[] },
        bottleBringer:   { skin:'medium', hair:'short',    hairColor:'black',  shirt:'#2cb67d', pants:'#445544', shoes:'#333333', items:['bag'] },
        loudFriend:      { skin:'medium', hair:'spiky',    hairColor:'orange', shirt:'#ffaa33', pants:'#886622', shoes:'#664411', items:['headphones'] },
        bigSpender:      { skin:'dark',   hair:'afro',     hairColor:'blonde', shirt:'#dd44aa', pants:'#882266', shoes:'#553344', items:['shades','chain'] },
        // Action: prop-based, intentional stance
        doorWatcher:     { skin:'tan',    hair:'slick',    hairColor:'black',  shirt:'#333344', pants:'#222233', shoes:'#111122', items:['shades','badge','clipboard'] },
        // Arrival: top-heavy, dramatic hair, entrance energy
        groupChatHost:   { skin:'dark',   hair:'afro',     hairColor:'black',  shirt:'#5577cc', pants:'#334466', shoes:'#223355', items:['clipboard','badge','crown'] },
        plusOnePrince:   { skin:'light',  hair:'slick',    hairColor:'blonde', shirt:'#ffd166', pants:'#aa8833', shoes:'#886622', items:['crown','bowtie','cape'] },
        nameDropper:     { skin:'tan',    hair:'long',     hairColor:'blonde', shirt:'#dd33aa', pants:'#882266', shoes:'#661155', items:['shades','scarf','earring','crown'] },
        // Action: prop-based
        porchBuddy:      { skin:'medium', hair:'cap',      hairColor:'brown',  shirt:'#66aa88', pants:'#447755', shoes:'#335544', items:['badge'] },
        fedUpRoommate:   { skin:'tan',    hair:'spiky',    hairColor:'red',    shirt:'#ee4422', pants:'#882211', shoes:'#661100', items:['earring','gloves'] },
        resetHost:       { skin:'tan',    hair:'bald',     hairColor:'black',  shirt:'#bbaa77', pants:'#665544', shoes:'#443322', items:['clipboard','apron'] },
        wingMan:         { skin:'brown',  hair:'short',    hairColor:'black',  shirt:'#448899', pants:'#335566', shoes:'#224444', items:['badge','shades'] },
        stagehand:       { skin:'tan',    hair:'cap',      hairColor:'black',  shirt:'#555566', pants:'#333344', shoes:'#222233', items:['gloves','vest','headphones'] },
        dealer:          { skin:'dark',   hair:'slick',    hairColor:'silver', shirt:'#442266', pants:'#331155', shoes:'#220044', items:['shades','chain','cane'] },
        // === VELVET ROOM ===
        // Arrival: top-heavy, dramatic
        mainCharacter:   { skin:'tan',    hair:'long',     hairColor:'purple', shirt:'#cc44cc', pants:'#882288', shoes:'#661166', items:['cape','crown'] },
        // Action: prop-based
        storyPoster:     { skin:'medium', hair:'beanie',   hairColor:'brown',  shirt:'#666688', pants:'#444466', shoes:'#333355', items:['camera','badge'] },
        danceCaptain:    { skin:'light',  hair:'ponytail', hairColor:'pink',   shirt:'#ff6699', pants:'#aa4466', shoes:'#882244', items:['earring','headphones','cane'] },
        // Departure: trailing details, scarf
        afterpartyHost:  { skin:'light',  hair:'slick',    hairColor:'black',  shirt:'#111122', pants:'#0a0a18', shoes:'#050510', items:['bowtie','vest','scarf'] },
        // Scoring: flashy, elegant, cape/glam
        wallflower:      { skin:'light',  hair:'long',     hairColor:'brown',  shirt:'#99aa88', pants:'#667755', shoes:'#445533', items:['scarf','earring'] },
        linkUpFriend:    { skin:'medium', hair:'bandana',  hairColor:'black',  shirt:'#5577cc', pants:'#334477', shoes:'#223366', items:['chain','badge','bowtie'] },
        headliner:       { skin:'medium', hair:'ponytail', hairColor:'pink',   shirt:'#ffcc00', pants:'#aa8800', shoes:'#886600', items:['earring','cape','crown'] },
        // Arrival: top-heavy
        socialClimber:   { skin:'tan',    hair:'ponytail', hairColor:'black',  shirt:'#334466', pants:'#222244', shoes:'#111133', items:['glasses','tie','crown'] },
        // Action: prop-based
        hypeSquad:       { skin:'medium', hair:'afro',     hairColor:'blonde', shirt:'#ee6633', pants:'#aa4422', shoes:'#882211', items:['headphones','chain'] },
        partyPhotographer: { skin:'tan',  hair:'short',    hairColor:'black',  shirt:'#888899', pants:'#555566', shoes:'#333344', items:['camera','bag'] },
        // === NIGHT MARKET ===
        // Action: prop-based
        windowWatcher:   { skin:'tan',    hair:'cap',      hairColor:'brown',  shirt:'#558844', pants:'#445533', shoes:'#334422', items:['backpack','shades'] },
        vipWrangler:     { skin:'light',  hair:'tophat',   hairColor:'white',  shirt:'#886644', pants:'#443322', shoes:'#221100', items:['monocle','cane','clipboard'] },
        // Departure: trailing, asymmetric
        tabRunner:       { skin:'medium', hair:'beanie',   hairColor:'black',  shirt:'#dd6633', pants:'#884422', shoes:'#553311', items:['apron','scarf'] },
        coolOffSmoker:   { skin:'medium', hair:'cap',      hairColor:'black',  shirt:'#44aadd', pants:'#335577', shoes:'#224466', items:['scarf','bag'] },
        // No ability
        bottlePopper:    { skin:'light',  hair:'short',    hairColor:'blonde', shirt:'#eebb33', pants:'#997722', shoes:'#775511', items:['vest','bowtie'] },
        // Scoring: flashy, polished
        bigPlanner:      { skin:'medium', hair:'slick',    hairColor:'blonde', shirt:'#557799', pants:'#334466', shoes:'#223355', items:['glasses','clipboard','tie'] },
        highRoller:      { skin:'tan',    hair:'slick',    hairColor:'silver', shirt:'#ddaa22', pants:'#997711', shoes:'#775500', items:['crown','chain','monocle'] },
        // Arrival: dramatic, entrance energy
        socialButterfly: { skin:'light',  hair:'pigtails', hairColor:'pink',   shirt:'#cc44cc', pants:'#883388', shoes:'#662266', items:['scarf','earring','cape'] },
        magnetGuest:     { skin:'dark',   hair:'short',    hairColor:'black',  shirt:'#7755bb', pants:'#554488', shoes:'#332266', items:['chain','earring','cape','crown'] },
        // === BACK ALLEY ===
        // Arrival
        addressLeaker:   { skin:'tan',    hair:'hood',     hairColor:'black',  shirt:'#cc2222', pants:'#661111', shoes:'#440000', items:['scar','bandolier','crown'] },
        // Departure: messy, trailing
        messyDrunk:      { skin:'medium', hair:'short',    hairColor:'red',    shirt:'#aa4422', pants:'#663311', shoes:'#442200', items:['scar','scarf'] },
        dramaStarter:    { skin:'tan',    hair:'mohawk',   hairColor:'red',    shirt:'#881133', pants:'#440022', shoes:'#330011', items:['scar','chain','earring','scarf'] },
        // Scoring: flashy
        chaosChaser:     { skin:'medium', hair:'bandana',  hairColor:'brown',  shirt:'#55cc77', pants:'#336644', shoes:'#224422', items:['bandolier','cape'] },
        lateLegend:      { skin:'light',  hair:'hood',     hairColor:'silver', shirt:'#7755bb', pants:'#554488', shoes:'#332266', items:['mask','cape','crown'] },
        // Action: prop-based
        rumorQueen:      { skin:'light',  hair:'pigtails', hairColor:'blonde', shirt:'#aa5588', pants:'#773366', shoes:'#552244', items:['earring','bag','shades'] },
        counselor:       { skin:'dark',   hair:'bald',     hairColor:'black',  shirt:'#556677', pants:'#334455', shoes:'#223344', items:['glasses','cane'] },
        cupid:           { skin:'light',  hair:'long',     hairColor:'blonde', shirt:'#ff88aa', pants:'#cc6688', shoes:'#aa4466', items:['cape','earring','crown','cane'] },
        // === TROUBLE ===
        gatecrasher:     { skin:'dark',   hair:'spiky',    hairColor:'green',  shirt:'#aa1111', pants:'#551111', shoes:'#330000', items:['scar','bandolier'] },
    };

    // ---- Sprite drawing engine ----
    function generateSpriteSheet(guestId) {
        if (_spriteCache[guestId]) return _spriteCache[guestId];
        const spriteBuildStart = performance.now();

        const bp = GUEST_SPRITES[guestId] || GUEST_SPRITES.familiarFace;
        const skin = SKIN[bp.skin] || SKIN.light;
        const skinDark = skinShade(skin, 30);
        const hairC = HAIR_COLORS[bp.hairColor] || bp.hairColor;
        const hairHi = colorShade(hairC, 30);
        const shirt = bp.shirt;
        const shirtHi = colorShade(shirt, 20);
        const shirtLo = colorShade(shirt, -25);
        const pants = bp.pants;
        const pantsLo = colorShade(pants, -20);
        const shoes = bp.shoes;
        const items = new Set(bp.items);

        const fw = SPRITE_W * SPRITE_SCALE;
        const fh = SPRITE_H * SPRITE_SCALE;
        const canvas = document.createElement('canvas');
        canvas.width = fw * SPRITE_FRAMES;
        canvas.height = fh;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = false;
        const s = SPRITE_SCALE;

        // Draw each frame
        for (let f = 0; f < SPRITE_FRAMES; f++) {
            const ox = f * SPRITE_W; // pixel offset for this frame
            const isIdle = f < 2;
            const frameIdx = f % 2; // 0 or 1 for the two sub-poses

            function px(x, y, color) {
                ctx.fillStyle = color;
                ctx.fillRect((ox + x) * s, y * s, s, s);
            }

            // Idle frames: frameIdx 0 = neutral, frameIdx 1 = slight bob (arms shift)
            // Walk frames: frameIdx 0 = left leg fwd, frameIdx 1 = right leg fwd

            // ---- HAIR (rows 0-3) ----
            switch (bp.hair) {
                case 'spiky':
                    px(4,0,hairC); px(6,0,hairC); px(8,0,hairC);
                    px(3,1,hairHi); px(5,1,hairC); px(7,1,hairC);
                    for (let x=3;x<=8;x++) px(x,2,hairC);
                    for (let x=3;x<=8;x++) px(x,3,hairC);
                    break;
                case 'long':
                    for (let x=4;x<=7;x++) px(x,0,hairC);
                    for (let x=3;x<=8;x++) px(x,1,hairC);
                    for (let x=3;x<=8;x++) px(x,2,hairC);
                    for (let x=3;x<=8;x++) px(x,3,hairC);
                    px(3,4,hairC); px(8,4,hairC);
                    px(3,5,hairC); px(8,5,hairC);
                    break;
                case 'slick':
                    for (let x=4;x<=7;x++) px(x,1,hairC);
                    for (let x=3;x<=8;x++) px(x,2,hairHi);
                    for (let x=3;x<=8;x++) px(x,3,hairC);
                    break;
                case 'bald':
                    for (let x=4;x<=7;x++) px(x,2,skinDark);
                    for (let x=3;x<=8;x++) px(x,3,skin);
                    break;
                case 'mohawk':
                    px(5,0,hairC); px(6,0,hairC);
                    px(5,1,hairHi); px(6,1,hairHi);
                    px(5,2,hairC); px(6,2,hairC);
                    for (let x=3;x<=8;x++) px(x,3,hairC);
                    break;
                case 'cap':
                    for (let x=2;x<=9;x++) px(x,2,shirt);
                    px(2,3,shirt);
                    for (let x=3;x<=8;x++) px(x,3,hairC);
                    break;
                case 'tophat':
                    for (let x=4;x<=7;x++) px(x,0,hairC);
                    for (let x=4;x<=7;x++) px(x,1,hairC);
                    for (let x=3;x<=8;x++) px(x,2,colorShade(hairC, -20));
                    for (let x=3;x<=8;x++) px(x,3,hairC);
                    break;
                case 'hood':
                    for (let x=3;x<=8;x++) px(x,1,shirtLo);
                    for (let x=3;x<=8;x++) px(x,2,shirt);
                    for (let x=3;x<=8;x++) px(x,3,shirt);
                    px(3,4,shirt); px(8,4,shirt);
                    break;
                case 'bandana':
                    for (let x=3;x<=8;x++) px(x,2,'#cc3333');
                    px(9,3,'#cc3333'); // trailing end
                    for (let x=3;x<=8;x++) px(x,3,hairC);
                    break;
                case 'beanie':
                    for (let x=3;x<=8;x++) px(x,1,shirt);
                    for (let x=3;x<=8;x++) px(x,2,colorShade(shirt,30));
                    for (let x=3;x<=8;x++) px(x,3,hairC);
                    break;
                case 'ponytail':
                    for (let x=4;x<=7;x++) px(x,1,hairC);
                    for (let x=3;x<=8;x++) px(x,2,hairC);
                    for (let x=3;x<=8;x++) px(x,3,hairC);
                    px(9,3,hairC); px(9,4,hairC); px(9,5,hairC); // tail
                    px(10,6,hairC);
                    break;
                case 'afro':
                    for (let x=3;x<=8;x++) px(x,0,hairC);
                    for (let x=2;x<=9;x++) px(x,1,hairC);
                    for (let x=2;x<=9;x++) px(x,2,hairHi);
                    for (let x=3;x<=8;x++) px(x,3,hairC);
                    px(2,3,hairC); px(9,3,hairC);
                    break;
                case 'pigtails':
                    for (let x=4;x<=7;x++) px(x,1,hairC);
                    for (let x=3;x<=8;x++) px(x,2,hairC);
                    for (let x=3;x<=8;x++) px(x,3,hairC);
                    px(2,3,hairC); px(2,4,hairC); px(2,5,hairC); // left pigtail
                    px(9,3,hairC); px(9,4,hairC); px(9,5,hairC); // right pigtail
                    break;
                default: // 'short'
                    for (let x=4;x<=7;x++) px(x,2,hairC);
                    for (let x=3;x<=8;x++) px(x,3,hairC);
                    break;
            }

            // ---- Crown (over hair) ----
            if (items.has('crown')) {
                px(4,0,'#ffd166'); px(5,0,'#ffaa22'); px(6,0,'#ffd166'); px(7,0,'#ffaa22');
                px(4,1,'#ffd166'); px(5,1,'#ffd166'); px(6,1,'#ffd166'); px(7,1,'#ffd166');
            }

            // ---- HEAD / FACE (rows 4-6) ----
            for (let x=4;x<=7;x++) { px(x,4,skin); px(x,5,skin); px(x,6,skin); }
            px(3,5,skin); px(8,5,skin); // ears
            // Eyes
            px(5,5,'#1a1a2e'); px(6,5,'#1a1a2e');
            // Mouth
            px(5,6,skinDark); px(6,6,skinDark);

            // Face accessories
            if (items.has('glasses')) {
                px(4,5,'#6688aa'); px(5,5,'#aaddff'); px(6,5,'#aaddff'); px(7,5,'#6688aa');
            }
            if (items.has('shades')) {
                px(4,5,'#111122'); px(5,5,'#1a1a33'); px(6,5,'#1a1a33'); px(7,5,'#111122');
            }
            if (items.has('monocle')) {
                px(6,5,'#ddcc88'); px(7,5,'#ddcc88'); px(7,6,'#bbaa66');
            }
            if (items.has('mask')) {
                px(4,5,'#eeeeee'); px(5,5,'#222233'); px(6,5,'#222233'); px(7,5,'#eeeeee');
            }
            if (items.has('scar')) {
                px(7,4,'#cc4444'); px(8,5,'#cc4444'); px(7,6,'#cc4444');
            }
            if (items.has('earring')) {
                px(3,5,'#ffd166');
            }

            // ---- BODY / SHIRT (rows 7-10) ----
            // Torso
            for (let y=7;y<=10;y++) {
                for (let x=4;x<=7;x++) px(x,y,shirt);
            }
            // Collar / neckline
            px(5,7,shirtHi); px(6,7,shirtHi);

            // Arms — animate per frame
            if (isIdle) {
                // idle: arms down; frameIdx 1 = slight arm shift
                const armDy = frameIdx === 1 ? 1 : 0;
                px(3,8+armDy,shirt); px(8,8+armDy,shirt);
                px(3,9+armDy,skin); px(8,9+armDy,skin); // hands
            } else {
                // walk: alternate arms
                if (frameIdx === 0) {
                    px(3,8,shirt); px(3,9,skin); // left arm back
                    px(9,9,shirt); px(9,10,skin); // right arm forward
                } else {
                    px(9,8,shirt); px(9,9,skin); // right arm back
                    px(2,9,shirt); px(2,10,skin); // left arm forward
                }
            }

            // ---- Body items ----
            if (items.has('bowtie')) {
                px(5,7,'#cc2244'); px(6,7,'#cc2244');
            }
            if (items.has('tie')) {
                px(5,7,'#cc2244'); px(5,8,'#cc2244'); px(5,9,'#aa1133');
            }
            if (items.has('chain')) {
                px(5,8,'#ffd166'); px(6,9,'#ffd166'); px(5,10,'#eebb44');
            }
            if (items.has('badge')) {
                px(6,8,'#ffd166'); px(7,8,'#eebb44');
            }
            if (items.has('gloves')) {
                // override hand pixels
                if (isIdle) {
                    const armDy = frameIdx === 1 ? 1 : 0;
                    px(3,9+armDy,'#eeeeee'); px(8,9+armDy,'#eeeeee');
                } else {
                    if (frameIdx === 0) { px(3,9,'#eeeeee'); px(9,10,'#eeeeee'); }
                    else { px(9,9,'#eeeeee'); px(2,10,'#eeeeee'); }
                }
            }
            if (items.has('vest')) {
                px(4,7,shirtLo); px(7,7,shirtLo);
                px(4,8,shirtLo); px(7,8,shirtLo);
                px(4,9,shirtLo); px(7,9,shirtLo);
            }
            if (items.has('apron')) {
                for (let x=4;x<=7;x++) { px(x,9,'#eeeecc'); px(x,10,'#eeeecc'); }
            }

            // ---- Scarf (wraps around neck, drapes) ----
            if (items.has('scarf')) {
                const scarfC = items.has('shades') ? '#ee4444' : '#44bbdd';
                px(4,7,scarfC); px(5,7,scarfC); px(6,7,scarfC); px(7,7,scarfC);
                px(3,8,scarfC); // draping end
                if (frameIdx === 1) px(3,9,scarfC); // sway
            }

            // ---- Cape (behind body) ----
            if (items.has('cape')) {
                const capeC = '#7733aa';
                px(3,8,capeC); px(8,8,capeC);
                px(3,9,capeC); px(8,9,capeC);
                px(3,10,capeC); px(8,10,capeC);
                px(2,10,capeC); px(9,10,capeC);
                if (frameIdx === 1) { px(2,11,capeC); px(9,11,capeC); }
            }

            // ---- Headphones ----
            if (items.has('headphones')) {
                px(3,3,'#333333'); px(8,3,'#333333');
                px(3,4,'#555555'); px(8,4,'#555555');
                px(4,2,'#444444'); px(7,2,'#444444');
            }

            // ---- Camera (hangs on chest) ----
            if (items.has('camera')) {
                px(5,9,'#333333'); px(6,9,'#444444'); px(6,10,'#333333');
                px(7,9,'#aaaaaa'); // flash
            }

            // ---- Clipboard (in hand) ----
            if (items.has('clipboard')) {
                if (isIdle) {
                    px(8,9,'#ddcc88'); px(8,10,'#ddcc88'); px(8,11,'#ccbb77');
                } else if (frameIdx === 0) {
                    px(9,10,'#ddcc88'); px(9,11,'#ddcc88');
                }
            }

            // ---- Bag (shoulder) ----
            if (items.has('bag')) {
                const bagC = '#996633';
                px(8,7,bagC);
                px(8,8,bagC); px(9,8,bagC);
                px(8,9,bagC); px(9,9,bagC);
                px(9,10,colorShade(bagC,-20));
            }

            // ---- Backpack ----
            if (items.has('backpack')) {
                const bpC = '#557744';
                px(3,7,bpC); px(2,8,bpC); px(3,8,bpC);
                px(2,9,bpC); px(3,9,bpC); px(2,10,bpC);
            }

            // ---- Holster (side) ----
            if (items.has('holster')) {
                px(8,9,'#443322'); px(8,10,'#443322'); px(8,11,'#554433');
            }

            // ---- Bandolier (diagonal strap) ----
            if (items.has('bandolier')) {
                px(7,7,'#554422'); px(6,8,'#554422'); px(5,9,'#554422'); px(4,10,'#554422');
                px(7,8,'#997744'); px(6,9,'#997744'); // ammo dots
            }

            // ---- Cane (right side) ----
            if (items.has('cane')) {
                const caneC = '#886644';
                if (isIdle) {
                    px(9,9,caneC); px(9,10,caneC); px(9,11,caneC); px(9,12,caneC); px(9,13,caneC);
                    px(10,9,'#ddcc88'); // handle
                } else {
                    // cane tilts while walking
                    const tilt = frameIdx === 0 ? 9 : 8;
                    px(tilt,10,caneC); px(tilt,11,caneC); px(9,12,caneC); px(9,13,caneC);
                    px(tilt+1,9,'#ddcc88');
                }
            }

            // ---- PANTS / LEGS (rows 11-13) ----
            if (isIdle) {
                // Standing: legs together, frameIdx 1 = subtle weight shift
                for (let y=11;y<=13;y++) {
                    px(4,y,pants); px(5,y,pants); px(6,y,pants); px(7,y,pants);
                }
                if (frameIdx === 1) {
                    // weight on right foot: left foot lifts 1px
                    px(4,13,pants); // left foot stays but lighter
                }
                // Subtle gap between legs
                px(5,13,pantsLo); px(6,13,pantsLo);
            } else {
                // Walking: alternate legs
                // Both frames have torso-level pants
                px(4,11,pants); px(5,11,pants); px(6,11,pants); px(7,11,pants);
                if (frameIdx === 0) {
                    // left leg forward, right leg back
                    px(3,12,pants); px(4,12,pants); px(5,12,pants);
                    px(6,12,pants); px(7,12,pants); px(8,12,pants);
                    px(3,13,pants); px(4,13,pants);  // left foot forward
                    px(7,13,pants); px(8,13,pants);  // right foot back
                } else {
                    // right leg forward, left leg back
                    px(6,12,pants); px(7,12,pants); px(8,12,pants);
                    px(3,12,pants); px(4,12,pants); px(5,12,pants);
                    px(7,13,pants); px(8,13,pants);  // right foot forward
                    px(3,13,pants); px(4,13,pants);  // left foot back
                }
            }

            // ---- FEET (rows 14-15) ----
            if (isIdle) {
                px(4,14,shoes); px(5,14,shoes); px(6,14,shoes); px(7,14,shoes);
                px(4,15,shoes); px(5,15,shoes); px(6,15,shoes); px(7,15,shoes);
            } else {
                if (frameIdx === 0) {
                    px(3,14,shoes); px(4,14,shoes); // left forward
                    px(7,14,shoes); px(8,14,shoes); // right back
                    px(3,15,shoes); px(4,15,shoes);
                    px(7,15,shoes); px(8,15,shoes);
                } else {
                    px(7,14,shoes); px(8,14,shoes); // right forward
                    px(3,14,shoes); px(4,14,shoes); // left back
                    px(7,15,shoes); px(8,15,shoes);
                    px(3,15,shoes); px(4,15,shoes);
                }
            }
        }

        const dataUrl = canvas.toDataURL('image/png');
        _spriteCache[guestId] = dataUrl;
        recordSpriteHitch(guestId, performance.now() - spriteBuildStart);
        return dataUrl;
    }

    function getActorHtml(guestId) {
        const sheetUrl = generateSpriteSheet(guestId);
        const fw = SPRITE_W * SPRITE_SCALE;
        const fh = SPRITE_H * SPRITE_SCALE;
        return `<div class="actor-body"><div class="actor-sprite" style="background-image:url(${sheetUrl});width:${fw}px;height:${fh}px;background-position:0 0;background-size:${fw * SPRITE_FRAMES}px ${fh}px"></div></div>`;
    }

    function setActorTransform(actor, x, y) {
        actor.renderX = x;
        actor.renderY = y;
        actor.el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    }

    function setActorTitle(actor) {
        if (!actor || !actor.el) return;
        actor.el.title = `${actor.guestName} • ${actor.behavior}`;
    }

    function setActorBehavior(actor, behavior) {
        if (!actor || actor.behavior === behavior) return;
        actor.behavior = behavior;
        setActorTitle(actor);
    }

    function setSceneHeavyMode(who, actorCount) {
        const scene = document.getElementById(`${who}-scene`);
        if (!scene) return;
        scene.classList.toggle('actor-heavy-mode', actorCount > ACTOR_HEAVY_SCENE_THRESHOLD);
    }

    function getGuestCardSpriteHtml(guestId) {
        const fw = SPRITE_W * SPRITE_SCALE;
        const fh = SPRITE_H * SPRITE_SCALE;
        const spritePolicy = getSpritePolicy(guestId);
        if (spritePolicy.strategy !== 'full' && !_spriteCache[guestId]) {
            scheduleSpriteWarmup([guestId]);
            return `<span class="slot-sprite slot-sprite-placeholder" style="width:${fw}px;height:${fh}px" aria-hidden="true">…</span>`;
        }
        const sheetUrl = generateSpriteSheet(guestId);
        return `<span class="slot-sprite" style="background-image:url(${sheetUrl});width:${fw}px;height:${fh}px;background-position:0 0;background-size:${fw * SPRITE_FRAMES}px ${fh}px" aria-hidden="true"></span>`;
    }


    function getPerformanceAssetCatalog() {
        const spriteAssets = Object.keys(GUEST_SPRITES).map((guestId) => ({
            id: `sprite:${guestId}`,
            type: 'material',
            shaderId: 'pixel-sprite',
            estimatedMb: 0.7,
            phases: ['loading', 'preMatch', 'liveMatch'],
            critical: guestId === 'familiarFace' || guestId === 'gatecrasher',
            fallback: 'lod',
            priority: guestId === 'familiarFace' ? 3 : 1,
        }));
        return [
            {
                id: 'image:venue-background',
                type: 'texture',
                shaderId: 'venue-bg',
                estimatedMb: 8,
                phases: ['loading', 'preMatch', 'liveMatch'],
                critical: true,
                fallback: 'placeholder',
                priority: 5,
            },
            ...spriteAssets,
        ];
    }

    function hydratePerformanceRuntime() {
        if (!window.PerformanceRuntime?.createRuntime || performanceRuntime) return;
        performanceRuntime = window.PerformanceRuntime.createRuntime({
            platformHint: `${navigator.userAgent || ''} ${navigator.platform || ''}`,
            assetCatalog: getPerformanceAssetCatalog(),
        });
    }

    function recordSpriteHitch(guestId, durationMs) {
        performanceRuntime?.recordHitch({
            assetId: `sprite:${guestId}`,
            shaderId: 'pixel-sprite',
            scene: currentScreen,
            matchContext: gameState?.phase || 'menu',
            durationMs,
        });
    }

    function flushSpriteWarmupQueue() {
        if (!spriteWarmupQueue.length) {
            warmupTimerId = null;
            return;
        }
        const guestId = spriteWarmupQueue.shift();
        if (guestId && !_spriteCache[guestId]) {
            generateSpriteSheet(guestId);
        }
        warmupTimerId = window.setTimeout(flushSpriteWarmupQueue, 20);
    }

    function scheduleSpriteWarmup(guestIds = []) {
        const filtered = guestIds.filter((id) => id && !_spriteCache[id]);
        if (!filtered.length) return;
        spriteWarmupQueue = [...new Set([...spriteWarmupQueue, ...filtered])];
        if (warmupTimerId) return;
        warmupTimerId = window.setTimeout(flushSpriteWarmupQueue, 0);
    }

    function getSpritePolicy(guestId) {
        const policy = performanceRuntime?.getMemoryPolicy(Object.keys(_spriteCache).length * 0.7);
        if (!policy) return { strategy: 'full' };
        if (policy.shouldTrim && !_spriteCache[guestId]) {
            return performanceRuntime.chooseFallback(`sprite:${guestId}`, 140);
        }
        return { strategy: 'full' };
    }

    const MIN_DECK_SIZE = 4;
    const MAX_DECK_SIZE = 15;
    const DECK_INSPECT_MAX_SIZE = 8;
    const ABLY_API_KEY = '_tDhUg.HYf2eA:VPJbNYIBgqUrolL5QzcLSyj4XRCheq3cizKtHVAtGCA';

    const TAG_ICONS = {
        VIP: '⭐',
        Performer: '🎤',
        Scout: '🔭',
        Broker: '💰',
        Outlaw: '💀',
    };

    function getTagIconsHtml(guest) {
        if (!guest.tags || !guest.tags.length) return '';
        return guest.tags.map(t => TAG_ICONS[t] || '').join('');
    }

    const VENUE_POOL_DESC = {
        velvetRoom: 'Lock stars in place and close at the right moment',
        nightMarket: 'Peek at the queue, bounce and score smart',
        backAlley: 'Push guests out, taunt opponents, stay cool',
    };

    const VENUE_STYLE_LABEL = {
        money: '\u{1F4B5}U+ Money',
        points: '\u2B50 Points',
        control: '\u{1F6E1} Control',
    };

    // Rival names
    const RIVAL_NAMES = [
        'The Crimson Fox', 'Midnight Ember', 'Velvet Edge',
        'Neon Pulse', 'The Gilded Owl', 'Shadow & Tonic',
    ];

    // === DOM References ===
    const screens = {
        title: document.getElementById('title-screen'),
        howToPlay: document.getElementById('how-to-play-screen'),
        setup: document.getElementById('setup-screen'),
        game: document.getElementById('game-screen'),
    };

    const titleCanvas = document.getElementById('title-canvas');
    const gameoverCanvas = document.getElementById('gameover-canvas');
    const gameEffectsCanvas = document.getElementById('game-effects-canvas');

    // === Screen Management ===
    function switchScreen(name) {
        Object.values(screens).forEach(s => s.classList.remove('active'));
        screens[name].classList.add('active');
        currentScreen = name;
    }

    function clearAnimLoop() {
        if (animLoopId) {
            cancelAnimationFrame(animLoopId);
            animLoopId = null;
        }
        if (animLoopTimeoutId) {
            clearTimeout(animLoopTimeoutId);
            animLoopTimeoutId = null;
        }
    }

    // === Animation Loop ===
    function startAnimLoop() {
        clearAnimLoop();
        function loop() {
            const now = performance.now();
            if (lastAnimFrameTs) {
                performanceRuntime?.recordHitch({
                    assetId: 'frame:main-loop',
                    shaderId: 'canvas2d',
                    scene: currentScreen,
                    matchContext: gameState?.phase || 'menu',
                    durationMs: now - lastAnimFrameTs,
                });
            }
            lastAnimFrameTs = now;
            if (currentScreen === 'title') {
                Renderer.drawTitleScreen(titleCanvas);
            } else if (currentScreen === 'game') {
                Renderer.drawGameEffects?.(gameEffectsCanvas, presentationState, gameState);
            }
            const shouldAnimate = currentScreen === 'title' || currentScreen === 'game';
            if (!shouldAnimate) {
                animLoopId = null;
                return;
            }

            if (document.hidden && currentScreen === 'title') {
                animLoopTimeoutId = setTimeout(() => {
                    animLoopTimeoutId = null;
                    loop();
                }, 250);
                return;
            }

            animLoopId = requestAnimationFrame(loop);
        }
        loop();
    }

    function startGameOverAnim(won) {
        function loop() {
            Renderer.drawGameOverScene(gameoverCanvas, won);
            if (currentScreen === 'game') {
                requestAnimationFrame(loop);
            }
        }
        loop();
    }

    // === Utility ===
    function escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }

    function isMultiplayer() {
        return multiplayerMode === 'multiplayer';
    }

    function setMultiplayerStatus(text) {
        const el = document.getElementById('multiplayer-status');
        if (el) el.textContent = text;
    }


    function updatePlayAreaLabels() {
        const playerLabelEl = document.getElementById('player-area-label');
        const rivalLabelEl = document.getElementById('rival-area-label');
        if (!playerLabelEl || !rivalLabelEl) return;

        if (!gameState) {
            playerLabelEl.textContent = 'YOU';
            rivalLabelEl.textContent = 'RIVAL';
            return;
        }

        playerLabelEl.textContent = gameState.player?.name || 'YOU';
        rivalLabelEl.textContent = gameState.rival?.name || 'RIVAL';
    }

    function getHudNode(key, id) {
        if (hudNodeCache[key] && hudNodeCache[key].isConnected) return hudNodeCache[key];
        const node = document.getElementById(id);
        hudNodeCache[key] = node || null;
        return node;
    }

    function ensureHudNodes() {
        return {
            roundNum: getHudNode('roundNum', 'hud-round-num'),
            roundTotal: getHudNode('roundTotal', 'hud-round-total'),
            phase: getHudNode('phase', 'hud-phase'),
            playerPts: getHudNode('playerPts', 'hud-player-pts'),
            playerMoney: getHudNode('playerMoney', 'player-money'),
            rivalPts: getHudNode('rivalPts', 'rival-pts'),
            rivalMoney: getHudNode('rivalMoney', 'rival-money'),
            playerHeatText: getHudNode('playerHeatText', 'player-heat-text'),
            rivalHeatText: getHudNode('rivalHeatText', 'rival-heat-text'),
        };
    }

    function showWaitingPopup(message) {
        closeWaitingPopup();
        waitingPopupBackdropEl = document.createElement('div');
        waitingPopupBackdropEl.className = 'multiplayer-popup-backdrop';
        waitingPopupEl = document.createElement('div');
        waitingPopupEl.className = 'multiplayer-popup';
        waitingPopupEl.textContent = message;
        document.body.appendChild(waitingPopupBackdropEl);
        document.body.appendChild(waitingPopupEl);
    }

    function updateWaitingPopup(message) {
        if (!waitingPopupEl) return;
        waitingPopupEl.textContent = message;
    }

    function closeWaitingPopup() {
        if (waitingPopupEl) {
            waitingPopupEl.remove();
            waitingPopupEl = null;
        }
        if (waitingPopupBackdropEl) {
            waitingPopupBackdropEl.remove();
            waitingPopupBackdropEl = null;
        }
    }

    function publishState() {
        if (!isMultiplayer() || multiplayerRole !== 'host' || !multiplayerSession || !gameState) return;
        multiplayerSession.publish('state-sync', { gameState, currentMarket });
    }

    function getLocalMarket() {
        if (!Array.isArray(currentMarket) && currentMarket && typeof currentMarket === 'object') {
            const marketForRole = multiplayerRole === 'join' ? currentMarket.rival : currentMarket.player;
            return Array.isArray(marketForRole) ? marketForRole : [];
        }
        return Array.isArray(currentMarket) ? currentMarket : [];
    }

    function setResultsPanelsVisible(isVisible) {
        const display = isVisible ? '' : 'none';
        document.getElementById('round-results-panel').style.display = display;
        const rivalResultsPanel = document.getElementById('rival-round-results-panel');
        if (rivalResultsPanel) rivalResultsPanel.style.display = display;
    }

    function syncPanelsForState() {
        if (!gameState) return;

        if (gameState.phase === 'buy') {
            document.getElementById('guest-phase-panel').style.display = 'none';
            setResultsPanelsVisible(false);
            document.getElementById('buy-phase-panel').style.display = '';
            document.getElementById('gameover-panel').style.display = 'none';
            renderShop();
            setPhoneBuyPhaseLayout(true);
            return;
        }

        if (gameState.phase === 'gameover') {
            document.getElementById('guest-phase-panel').style.display = 'none';
            setResultsPanelsVisible(false);
            document.getElementById('buy-phase-panel').style.display = 'none';
            document.getElementById('gameover-panel').style.display = '';
            setPhoneBuyPhaseLayout(false);
            return;
        }

        if (Game.bothDone(gameState)) {
            document.getElementById('guest-phase-panel').style.display = 'none';
            setResultsPanelsVisible(true);
            document.getElementById('buy-phase-panel').style.display = 'none';
            document.getElementById('gameover-panel').style.display = 'none';
            // If buy phase has already started (results being shown before shop opens), keep compact HUD.
            setPhoneBuyPhaseLayout(gameState.phase === 'buy');
            return;
        }

        document.getElementById('guest-phase-panel').style.display = '';
        setResultsPanelsVisible(false);
        document.getElementById('buy-phase-panel').style.display = 'none';
        document.getElementById('gameover-panel').style.display = 'none';
        setPhoneBuyPhaseLayout(false);
    }

    function setPhoneBuyPhaseLayout(isBuyPhase) {
        const phoneScreenEl = document.querySelector('#phone-hud .phone-screen');
        if (!phoneScreenEl) return;
        phoneScreenEl.classList.toggle('buy-phase-compact', !!isBuyPhase);
        invalidateVenueGeometryCache();
    }

    function mapStateToJoinPerspective(state) {
        if (!state || multiplayerRole !== 'join') return state;

        const winner = state.winner === 'player'
            ? 'rival'
            : state.winner === 'rival'
                ? 'player'
                : state.winner;

        return {
            ...state,
            player: state.rival,
            rival: state.player,
            winner,
        };
    }

    function refreshAll() {
        if (!gameState) return;
        syncSelectedGridGuest();
        syncPanelsForState();
        renderHouseGrid('player');
        renderHouseGrid('rival');
        renderArrivingGuest('player');
        renderArrivingGuest('rival');
        updateGuestDetail();
        updateVenueStatus('player');
        updateVenueStatus('rival');
        updatePlayAreaLabels();
        updateHUD();
        applyPartyView(false);
    }


    function applyPartyView(animate = true) {
        // Split-screen: both views visible, no transform needed
        invalidateVenueGeometryCache();
    }

    function setPartyView(view, animate = true) {
        if (view !== 'player' && view !== 'rival') return;
        activePartyView = view;
        removeTooltip();
        invalidateVenueGeometryCache();
        applyPartyView(animate);
        updateHUD();
        updateGuestDetail();
    }

    function bindPartyCarouselInteractions() {
        // Split-screen: no carousel interactions needed
    }

    function syncSelectedGridGuest() {
        if (!gameState) {
            selectedGridGuest = null;
            return;
        }
        const p = gameState.player;
        if (!p.arrivingGuest || p.doorClosed || p.busted) {
            selectedGridGuest = null;
            return;
        }
        if (!selectedGridGuest) {
            selectedGridGuest = { guestId: p.arrivingGuest, source: 'arriving' };
            return;
        }
        if (selectedGridGuest.source === 'arriving' && selectedGridGuest.guestId !== p.arrivingGuest) {
            selectedGridGuest = { guestId: p.arrivingGuest, source: 'arriving' };
            return;
        }
        if (selectedGridGuest.source === 'house') {
            const inHouse = p.house.some((entry) => {
                if (selectedGridGuest.instanceId != null && typeof entry !== 'string') {
                    return entry.instanceId === selectedGridGuest.instanceId;
                }
                return (entry.guestId || entry) === selectedGridGuest.guestId;
            });
            if (!inHouse) {
                selectedGridGuest = { guestId: p.arrivingGuest, source: 'arriving' };
            }
        }
    }


    function refreshSelectedGridSlotVisual() {
        const slotsEl = document.getElementById('player-slots');
        if (!slotsEl) return;

        slotsEl.querySelectorAll('.guest-slot.selected').forEach((slot) => slot.classList.remove('selected'));
        if (!selectedGridGuest) return;

        const occupiedSlots = slotsEl.querySelectorAll('.occupied-slot[data-guest-id]');
        occupiedSlots.forEach((slot) => {
            const sameSource = (slot.dataset.slotSource || '') === selectedGridGuest.source;
            const sameGuest = (slot.dataset.guestId || '') === selectedGridGuest.guestId;
            if (!sameSource || !sameGuest) return;

            if (selectedGridGuest.source === 'house' && selectedGridGuest.instanceId != null) {
                if ((slot.dataset.instanceId || '') !== String(selectedGridGuest.instanceId)) return;
            }
            slot.classList.add('selected');
        });
    }

    function handleRemoteEvent(evt) {
        if (!evt || !evt.type) return;

        if (evt.type === 'player-joined' && multiplayerRole === 'host' && pendingHostMatchConfig) {
            const profile = evt.payload?.profile || {};
            updateWaitingPopup('Connected!');
            setMultiplayerStatus('Connected! Starting match...');
            startGame(pendingHostMatchConfig.name, pendingHostMatchConfig.venueType, pendingHostMatchConfig.pointTarget, {
                rivalName: profile.name || 'Challenger',
                rivalVenue: profile.venueId,
                rivalDeck: profile.deck,
                rivalGuestList: profile.guestList,
            });
            multiplayerSession?.publish('match-start', {
                hostConfig: pendingHostMatchConfig,
                stateSnapshot: gameState,
                marketSnapshot: currentMarket,
            });
            pendingHostMatchConfig = null;
            setTimeout(closeWaitingPopup, 700);
            return;
        }

        if (evt.type === 'match-start' && multiplayerRole === 'join') {
            closeWaitingPopup();
            const hostConfig = evt.payload?.hostConfig;
            if (!hostConfig) return;
            const localName = document.getElementById('venue-name-input')?.value.trim() || 'My Venue';
            startGame(escapeHtml(localName), loadoutState?.venueId || hostConfig.venueType, hostConfig.pointTarget, {
                rivalName: hostConfig.name,
                rivalVenue: hostConfig.venueType,
            });

            if (evt.payload?.stateSnapshot) {
                gameState = mapStateToJoinPerspective(evt.payload.stateSnapshot);
                currentMarket = evt.payload.marketSnapshot || currentMarket;
                refreshAll();
            }

            setMultiplayerStatus('Connected!');
            return;
        }

        if (evt.type === 'state-sync' && evt.payload?.gameState) {
            const incoming = mapStateToJoinPerspective(evt.payload.gameState);
            const prevPlayerKey = gameState ? `${gameState.player.arrivingGuest || ''}|${gameState.player.doorClosed}|${gameState.player.busted}|${gameState.player.heat}|${gameState.player.roundMoney}|${gameState.player.roundPoints}|${gameState.player.house.length}` : null;
            const prevRivalKey = gameState ? `${gameState.rival.arrivingGuest || ''}|${gameState.rival.doorClosed}|${gameState.rival.busted}|${gameState.rival.heat}|${gameState.rival.house.length}` : null;
            const prevPhase = gameState ? gameState.phase : null;
            const newPlayerKey = `${incoming.player.arrivingGuest || ''}|${incoming.player.doorClosed}|${incoming.player.busted}|${incoming.player.heat}|${incoming.player.roundMoney}|${incoming.player.roundPoints}|${incoming.player.house.length}`;
            const newRivalKey = `${incoming.rival.arrivingGuest || ''}|${incoming.rival.doorClosed}|${incoming.rival.busted}|${incoming.rival.heat}|${incoming.rival.house.length}`;

            gameState = incoming;
            currentMarket = evt.payload.currentMarket || currentMarket;
            updatePlayAreaLabels();

            // Only sync panels if phase actually changed (can trigger layout recalcs)
            if (prevPhase !== gameState.phase) {
                syncPanelsForState();

                // Render game-over / round-results content for the join player
                if (gameState.phase === 'gameover') {
                    showGameOver();
                } else if (Game.bothDone(gameState) && prevPhase === 'guest') {
                    renderRoundResultsContent();
                }
            }

            // Only update HUD if game structure or round changed
            if (prevRivalKey !== newRivalKey || prevPhase !== gameState.phase) {
                updateHUD();
            }

            // Only re-render rival UI if their state actually changed
            if (prevRivalKey !== newRivalKey) {
                renderHouseGrid('rival');
                renderArrivingGuest('rival');
                updateVenueStatus('rival');
            }

            // Only re-render player UI if their state actually changed
            if (prevPlayerKey !== newPlayerKey) {
                renderHouseGrid('player');
                renderArrivingGuest('player');
                updateGuestDetail();
                updateVenueStatus('player');
            }
            return;
        }

        if (multiplayerRole !== 'host') return;
        if (evt.type !== 'request-action') return;

        const action = evt.payload?.action;
        const actor = evt.payload?.actor || 'rival';
        if (action === 'admit') runAdmit(actor);
        else if (action === 'ability') runAbility(actor);
        else if (action === 'close') runCloseDoor(actor);
        else if (action === 'done-shopping') runDoneShopping(actor);
        else if (action === 'buy') runBuyGuest(actor, evt.payload?.guestId);
    }

    function getActorState(actor) {
        if (actor === 'rival') {
            return { self: gameState.rival, opponent: gameState.player, selfKey: 'rival', opponentKey: 'player' };
        }
        return { self: gameState.player, opponent: gameState.rival, selfKey: 'player', opponentKey: 'rival' };
    }

    function setMomentHint(momentType, durationMs = 1200) {
        presentationMomentHint = momentType || null;
        if (presentationMomentTimerId) {
            clearTimeout(presentationMomentTimerId);
            presentationMomentTimerId = null;
        }
        if (presentationMomentHint && Number.isFinite(durationMs) && durationMs > 0) {
            presentationMomentTimerId = setTimeout(() => {
                presentationMomentHint = null;
                presentationMomentTimerId = null;
                syncPresentationState();
            }, durationMs);
        }
        syncPresentationState();
    }

    function updateStateDramaBanner(state, feedbackText = '') {
        const banner = document.getElementById('state-drama-banner');
        if (!banner) return;

        if (feedbackText && typeof feedbackText === 'string') {
            banner.textContent = feedbackText;
            return;
        }

        if (!state) {
            banner.textContent = 'Venue Systems Stable • Doors Open';
            return;
        }

        if (state.momentType === 'win') {
            banner.textContent = 'Momentum Spike • Rival Floor Collapsing';
            return;
        }
        if (state.momentType === 'loss') {
            banner.textContent = 'Security Breach • Rival Controls The Night';
            return;
        }
        if (state.heatBand === 'critical' || state.heatBand === 'bust') {
            banner.textContent = 'BUST RISK CRITICAL • Warning Lights Active';
            return;
        }
        if (state.rivalThreat === 'high') {
            banner.textContent = 'Rival Pressure High • Hold Your Crowd';
            return;
        }
        if (state.momentType === 'rare_admit') {
            banner.textContent = 'VIP ARRIVAL • Spotlight On Your Floor';
            return;
        }

        banner.textContent = 'Crowd Energy Rising • Keep The Door Flowing';
    }

    function applyPresentationStateToDom(state) {
        const gameScreen = document.getElementById('game-screen');
        if (!gameScreen || !state) return;
        gameScreen.dataset.heatBand = state.heatBand;
        gameScreen.dataset.momentType = state.momentType;
        gameScreen.dataset.pressure = state.pressure;
        gameScreen.dataset.venueMood = state.venueMood;
        gameScreen.dataset.rivalThreat = state.rivalThreat;
        updateStateDramaBanner(state);
    }

    function syncPresentationState(meta = {}) {
        const previous = presentationState;
        const derivePresentationState = window.Presentation?.derivePresentationState;
        if (!derivePresentationState) return previous;

        const presentationKey = gameState
            ? [
                gameState.phase,
                gameState.round,
                gameState.player?.heat,
                gameState.player?.busted ? 1 : 0,
                gameState.player?.doorClosed ? 1 : 0,
                gameState.rival?.heat,
                gameState.rival?.busted ? 1 : 0,
                gameState.rival?.doorClosed ? 1 : 0,
                presentationMomentHint || '',
            ].join('|')
            : `no-state|${presentationMomentHint || ''}`;
        if (!meta.force && presentationKey === lastPresentationSyncKey) {
            return previous;
        }
        lastPresentationSyncKey = presentationKey;

        presentationState = derivePresentationState({
            gameState,
            previousState: previous,
            momentHint: presentationMomentHint,
        });
        applyPresentationStateToDom(presentationState);

        if (gameState && previous) {
            if (gameState.player?.heat !== undefined && gameState.player.heat !== (meta.previousPlayerHeat ?? gameState.player.heat)) {
                presentationBus.emit(presentationEvents.HEAT_CHANGED, {
                    who: 'player',
                    previousHeat: meta.previousPlayerHeat,
                    currentHeat: gameState.player.heat,
                    heatBand: presentationState.heatBand,
                });
            }
            if (gameState.rival?.heat !== undefined && gameState.rival.heat !== (meta.previousRivalHeat ?? gameState.rival.heat)) {
                presentationBus.emit(presentationEvents.HEAT_CHANGED, {
                    who: 'rival',
                    previousHeat: meta.previousRivalHeat,
                    currentHeat: gameState.rival.heat,
                });
            }
            if (presentationState.heatBand === 'critical' && previous.heatBand !== 'critical' && !gameState.player?.busted) {
                presentationBus.emit(presentationEvents.BUST_WARNING, {
                    who: 'player',
                    heat: gameState.player.heat,
                });
            }
        }

        return presentationState;
    }

    // === HUD Update ===
    function updateHUD() {
        if (!gameState) return;
        const p = gameState.player;
        const {
            roundNum: hudRoundNumEl,
            roundTotal: hudRoundTotalEl,
            phase: hudPhaseEl,
            playerPts: hudPlayerPtsEl,
            playerMoney: playerMoneyEl,
            rivalPts: rivalPtsEl,
            rivalMoney: rivalMoneyEl,
            playerHeatText,
            rivalHeatText,
        } = ensureHudNodes();

        if (!hudRoundNumEl || !hudRoundTotalEl || !hudPhaseEl || !hudPlayerPtsEl || !playerMoneyEl) {
            return;
        }

        hudRoundNumEl.textContent = gameState.round;
        hudRoundTotalEl.textContent = gameState.pointTarget;
        hudPhaseEl.textContent =
            gameState.phase === 'guest' ? 'GUEST PHASE' :
                gameState.phase === 'buy' ? 'BUY PHASE' : 'GAME OVER';

        const r = gameState.rival;
        const displayedPlayerPoints = p.points + (p.roundPoints || 0);
        const displayedPlayerMoney = p.money + (p.roundMoney || 0);
        const displayedRivalPoints = r.points + (r.roundPoints || 0);
        const displayedRivalMoney = r.money + (r.roundMoney || 0);

        emitHudDeltaPing('points', displayedPlayerPoints, hudDeltaSnapshot.player.points, hudPlayerPtsEl, 'below');
        emitHudDeltaPing('money', displayedPlayerMoney, hudDeltaSnapshot.player.money, playerMoneyEl, 'below');
        emitHudDeltaPing('points', displayedRivalPoints, hudDeltaSnapshot.rival.points, rivalPtsEl, 'below');
        emitHudDeltaPing('money', displayedRivalMoney, hudDeltaSnapshot.rival.money, rivalMoneyEl, 'below');
        emitHudDeltaPing('heat', p.heat, hudDeltaSnapshot.player.heat, playerHeatText, 'above');
        emitHudDeltaPing('heat', r.heat, hudDeltaSnapshot.rival.heat, rivalHeatText, 'above');

        hudDeltaSnapshot.player.points = displayedPlayerPoints;
        hudDeltaSnapshot.player.money = displayedPlayerMoney;
        hudDeltaSnapshot.player.heat = p.heat;
        hudDeltaSnapshot.rival.heat = r.heat;
        hudDeltaSnapshot.rival.points = displayedRivalPoints;
        hudDeltaSnapshot.rival.money = displayedRivalMoney;

        hudPlayerPtsEl.textContent = `⭐ ${displayedPlayerPoints}`;
        playerMoneyEl.textContent = `💵 $${displayedPlayerMoney}`;
        if (rivalPtsEl) rivalPtsEl.textContent = `⭐ ${displayedRivalPoints}`;
        if (rivalMoneyEl) rivalMoneyEl.textContent = `💵 $${displayedRivalMoney}`;

        const playerVenue = Game.VENUES[p.venueId];
        updateHeatBar('player', p.heat, Game.getHeatCapacity(playerVenue, p), p.busted);
        updateHeatBar('rival', r.heat, Game.getHeatCapacity(Game.VENUES[r.venueId], r), r.busted);
        syncPresentationState();
    }

    function updateHeatBar(who, heat, max, busted = false) {
        const fill = getHudNode(who === 'player' ? 'playerHeatFill' : 'rivalHeatFill', `${who}-heat-fill`);
        const text = getHudNode(who === 'player' ? 'playerHeatText' : 'rivalHeatText', `${who}-heat-text`);
        if (!fill || !text) return;
        const pct = busted ? 100 : Math.min(100, (heat / max) * 100);
        fill.style.width = pct + '%';
        let nextClass = 'safe';
        if (pct > 85) nextClass = 'critical';
        else if (pct > 70) nextClass = 'danger';
        else if (pct > 50) nextClass = 'warning';
        if (heatBarClassSnapshot[who] !== nextClass) {
            fill.className = `heat-fill ${nextClass}`;
            heatBarClassSnapshot[who] = nextClass;
        }
        text.textContent = `\u{1F525} ${heat}/${max}`;
    }

    function emitHudDeltaPing(statType, nextValue, previousValue, targetEl, placement = 'above') {
        if (!targetEl || previousValue == null) return;
        const delta = Number(nextValue) - Number(previousValue);
        if (!Number.isFinite(delta) || delta === 0) return;

        let color = '#ffd166';
        if (statType === 'heat') {
            color = delta > 0 ? '#ff5c5c' : '#4cc9f0';
        } else if (statType === 'money') {
            color = delta > 0 ? '#2cb67d' : '#f59e0b';
        } else if (statType === 'points') {
            color = '#ffd166';
        }

        const sign = delta > 0 ? '+' : '';
        spawnNumberPing(targetEl, `${sign}${delta}`, color, placement);
    }

    function spawnNumberPing(targetEl, text, color, placement = 'above', variantClass = '', motion = null) {
        if (!targetEl || !text) return;
        const rect = targetEl.getBoundingClientRect();
        if (!rect || (rect.width === 0 && rect.height === 0)) return;

        const ping = document.createElement('div');
        ping.className = `number-ping ${placement === 'below' ? 'below' : 'above'} ${variantClass}`.trim();
        ping.style.setProperty('--ping-color', color || '#ffd166');
        if (motion) {
            if (Number.isFinite(motion.driftX)) ping.style.setProperty('--ping-drift-x', `${motion.driftX}px`);
            if (Number.isFinite(motion.driftY)) ping.style.setProperty('--ping-drift-y', `${motion.driftY}px`);
        }
        const startOffsetY = motion && Number.isFinite(motion.startOffsetY) ? motion.startOffsetY : 0;
        ping.style.left = `${rect.left + (rect.width / 2)}px`;
        ping.style.top = `${placement === 'below' ? rect.bottom + 6 : rect.top - 6 + startOffsetY}px`;

        const reel = document.createElement('span');
        reel.className = 'number-ping-reel';
        reel.textContent = text;
        ping.appendChild(reel);

        document.body.appendChild(ping);
        requestAnimationFrame(() => ping.classList.add('is-visible'));

        setTimeout(() => {
            ping.classList.remove('is-visible');
            setTimeout(() => {
                if (ping.isConnected) ping.remove();
            }, 650);
        }, 1900);
    }

    function spawnAbilityIconGhost(targetEl, iconText, motion = null) {
        if (!targetEl || !iconText) return;
        const rect = targetEl.getBoundingClientRect();
        if (!rect || (rect.width === 0 && rect.height === 0)) return;

        const ghost = document.createElement('div');
        ghost.className = 'ability-icon-ghost';
        if (motion) {
            if (Number.isFinite(motion.driftX)) ghost.style.setProperty('--ping-drift-x', `${motion.driftX}px`);
            if (Number.isFinite(motion.driftY)) ghost.style.setProperty('--ping-drift-y', `${motion.driftY}px`);
        }
        const startOffsetY = motion && Number.isFinite(motion.startOffsetY) ? motion.startOffsetY : -24;
        ghost.style.left = `${rect.left + (rect.width / 2)}px`;
        ghost.style.top = `${rect.top - 6 + startOffsetY}px`;

        const iconEl = document.createElement('span');
        iconEl.className = 'ability-icon-ghost-reel';
        iconEl.textContent = iconText;
        ghost.appendChild(iconEl);

        document.body.appendChild(ghost);
        requestAnimationFrame(() => ghost.classList.add('is-visible'));

        setTimeout(() => {
            ghost.classList.remove('is-visible');
            setTimeout(() => {
                if (ghost.isConnected) ghost.remove();
            }, 650);
        }, 1900);
    }

    function markAbilityOverflowActive(targetEl) {
        if (!targetEl) return;
        const slotsEl = targetEl.closest('.guest-slots');
        const sceneEl = targetEl.closest('.venue-scene');
        [slotsEl, sceneEl].forEach((el) => {
            if (!el) return;
            el.classList.add('close-door-payout-active');
            const priorTimer = abilityOverflowTimers.get(el);
            if (priorTimer) clearTimeout(priorTimer);
            const timerId = setTimeout(() => {
                el.classList.remove('close-door-payout-active');
                abilityOverflowTimers.delete(el);
            }, 620);
            abilityOverflowTimers.set(el, timerId);
        });
    }

    function triggerGuestSlotPopup(targetEl, pings, options = {}) {
        if (!targetEl || !pings?.length) return Promise.resolve();
        const { animateSlot = false, onCount = null, abilityIconGhost = null } = options;
        const usesSlotPopAnimation = !!animateSlot;
        markAbilityOverflowActive(targetEl);
        targetEl.classList.remove('ability-ping-highlight');
        targetEl.classList.remove('ability-ping-pop');
        void targetEl.offsetWidth; // reflow to restart animation
        targetEl.classList.add('ability-ping-highlight');
        if (!usesSlotPopAnimation) {
            targetEl.classList.add('ability-ping-pop');
        }
        if (animateSlot) {
            targetEl.classList.add('close-door-payout-slot', 'is-payout-animating');
        }
        setTimeout(() => {
            targetEl.classList.remove('ability-ping-highlight');
            if (!usesSlotPopAnimation) {
                targetEl.classList.remove('ability-ping-pop');
            }
        }, 500);

        if (typeof onCount === 'function') onCount();

        if (abilityIconGhost) {
            const driftX = (Math.random() * 36) - 18;
            spawnAbilityIconGhost(targetEl, abilityIconGhost, { driftX, driftY: -86, startOffsetY: -34 });
        }

        pings.forEach((ping, i) => {
            const delay = i * 80;
            const driftX = (Math.random() * 56) - 28;
            if (ping.type === 'money') {
                setTimeout(() => {
                    spawnNumberPing(
                        targetEl,
                        `+$${ping.value}`,
                        '#2cb67d',
                        'above',
                        'arcade-burst',
                        { driftX, driftY: -62, startOffsetY: -10 },
                    );
                }, delay);
            } else if (ping.type === 'points') {
                setTimeout(() => {
                    spawnNumberPing(
                        targetEl,
                        `+${ping.value}`,
                        '#ffd166',
                        'above',
                        'arcade-burst',
                        { driftX, driftY: -70, startOffsetY: 0 },
                    );
                }, delay);
            }
        });

        if (!animateSlot) return Promise.resolve();

        return new Promise((resolve) => {
            const done = () => {
                targetEl.removeEventListener('animationend', done);
                targetEl.classList.remove('is-payout-animating', 'close-door-payout-slot');
                resolve();
            };
            targetEl.addEventListener('animationend', done);
            window.setTimeout(done, 520);
        });
    }

    function spawnAbilityPings(targetEl, pings) {
        return triggerGuestSlotPopup(targetEl, pings, { animateSlot: true });
    }

    function spawnGroupedAbilityPings(pings, resolveTarget) {
        if (!Array.isArray(pings) || !pings.length || typeof resolveTarget !== 'function') return;
        const grouped = new Map();
        pings.forEach((ping) => {
            const targetEl = resolveTarget(ping);
            if (!targetEl) return;
            const existing = grouped.get(targetEl);
            if (existing) {
                existing.push(ping);
            } else {
                grouped.set(targetEl, [ping]);
            }
        });
        grouped.forEach((targetPings, targetEl) => {
            spawnAbilityPings(targetEl, targetPings);
        });
    }

    function hasValuePings(pings) {
        return Array.isArray(pings) && pings.some((ping) => ping?.type === 'money' || ping?.type === 'points');
    }

    function isValueEffectText(effectText) {
        if (!effectText) return false;
        return /\bscored\b.+\bpoints\b/i.test(effectText)
            || /\bgained\b.+\bmoney\b/i.test(effectText);
    }

    function animateCloseDoorPayoutGuest(who, processedGuest, onCount = null) {
        const slotsEl = document.getElementById(`${who}-slots`);
        const guestId = processedGuest?.guestId;
        const instanceId = processedGuest?.instanceId;
        const guest = Game.GUESTS[guestId];
        if (!slotsEl || !guest || !guestId) return Promise.resolve();

        let slot = null;
        if (instanceId != null) {
            slot = slotsEl.querySelector(`.occupied-slot[data-instance-id="${instanceId}"]`);
        }
        if (!slot) {
            slot = slotsEl.querySelector(`.occupied-slot[data-guest-id="${guestId}"]`);
        }
        if (!slot) return Promise.resolve();

        const pings = [];
        if ((guest.money || 0) > 0) pings.push({ type: 'money', value: guest.money || 0 });
        if ((guest.points || 0) > 0) pings.push({ type: 'points', value: guest.points || 0 });
        if (!pings.length) {
            if (typeof onCount === 'function') onCount();
            return Promise.resolve();
        }
        return triggerGuestSlotPopup(slot, pings, { animateSlot: true, onCount });
    }

    function registerCloseDoorGuestPayout(who, guestId) {
        if (!gameState || !guestId) return;
        const actor = who === 'player' ? gameState.player : gameState.rival;
        const guest = Game.GUESTS[guestId];
        if (!actor || !guest) return;

        actor.roundMoney += guest.money || 0;
        actor.roundPoints += guest.points || 0;
        actor.guestMoney = Math.max(0, (actor.guestMoney || 0) - (guest.money || 0));
        actor.guestPoints = Math.max(0, (actor.guestPoints || 0) - (guest.points || 0));
    }

    async function runCloseDoorPayoutSequence(who, processedGuests = []) {
        if (!processedGuests.length) return;
        const slotsEl = document.getElementById(`${who}-slots`);
        const sceneEl = document.getElementById(`${who}-scene`);
        if (slotsEl) slotsEl.classList.add('close-door-payout-active');
        if (sceneEl) sceneEl.classList.add('close-door-payout-active');
        for (const processedGuest of processedGuests) {
            const handleCount = () => {
                registerCloseDoorGuestPayout(who, processedGuest?.guestId);
                updateHUD();
                publishState();
            };
            // eslint-disable-next-line no-await-in-loop
            await animateCloseDoorPayoutGuest(who, processedGuest, handleCount);
        }
        if (slotsEl) slotsEl.classList.remove('close-door-payout-active');
        if (sceneEl) sceneEl.classList.remove('close-door-payout-active');
    }

    function animateRoundScoringBonusGuest(who, scoringBonus) {
        const slotsEl = document.getElementById(`${who}-slots`);
        if (!slotsEl || !scoringBonus?.pings?.length) return Promise.resolve();

        let slot = null;
        if (scoringBonus.instanceId != null) {
            slot = slotsEl.querySelector(`.occupied-slot[data-instance-id="${scoringBonus.instanceId}"]`);
        }
        if (!slot && scoringBonus.guestId) {
            slot = slotsEl.querySelector(`.occupied-slot[data-guest-id="${scoringBonus.guestId}"]`);
        }
        if (!slot) return Promise.resolve();
        // Trigger scoring sparkle on floor actor
        if (scoringBonus.guestId) {
            triggerFloorScoringSparkle(who, scoringBonus.guestId);
        }
        const abilityIconGhost = scoringBonus.guestId ? Game.GUESTS[scoringBonus.guestId]?.ability?.icon : null;
        return triggerGuestSlotPopup(slot, scoringBonus.pings, { animateSlot: true, abilityIconGhost });
    }

    function triggerFloorScoringSparkle(who, guestId) {
        const actors = venueActors[who];
        if (!actors) return;
        for (const actor of actors.values()) {
            if (actor.guestId === guestId && actor.el) {
                actor.el.classList.add('scoring-active');
                setTimeout(() => actor.el.classList.remove('scoring-active'), 700);
                break;
            }
        }
    }

    async function runRoundScoringBonusSequence() {
        if (!gameState || gameState.phase !== 'guest') return;
        const participants = [
            { who: 'player', actor: gameState.player },
            { who: 'rival', actor: gameState.rival },
        ];

        for (const participant of participants) {
            const actor = participant.actor;
            if (!actor || actor.busted) continue;
            const venue = Game.VENUES[actor.venueId];
            const events = Game.getRoundScoringBonusEvents(actor, venue);
            for (const scoringBonus of events) {
                // eslint-disable-next-line no-await-in-loop
                await animateRoundScoringBonusGuest(participant.who, scoringBonus);
            }
        }
    }

    async function runRoundResultsTransition() {
        if (roundScoringBonusSequenceActive) return;
        roundScoringBonusSequenceActive = true;
        try {
            await new Promise((resolve) => setTimeout(resolve, 220));
            await runRoundScoringBonusSequence();
            await new Promise((resolve) => setTimeout(resolve, 240));
            showRoundResults();
        } finally {
            roundScoringBonusSequenceActive = false;
        }
    }

    const ABILITY_PACKAGE_SVG = {
        curate: '<span style="font-size:10px; line-height:1; display:inline-block; width:12px; text-align:center;">🧭</span>',
        plusOne: '<span style="font-size:10px; line-height:1; display:inline-block; width:12px; text-align:center;">➕</span>',
        bounce: '<span style="font-size:10px; line-height:1; display:inline-block; width:12px; text-align:center;">📋</span>',
        boot: '<span style="font-size:10px; line-height:1; display:inline-block; width:12px; text-align:center;">🥾</span>',
        nudge: '<span style="font-size:10px; line-height:1; display:inline-block; width:12px; text-align:center;">💥</span>',
        refresh: '<span style="font-size:10px; line-height:1; display:inline-block; width:12px; text-align:center;">🔄</span>',
        crashTheParty: '<span style="font-size:10px; line-height:1; display:inline-block; width:12px; text-align:center;">💣</span>',
        cool1: '<span style="font-size:10px; line-height:1; display:inline-block; width:12px; text-align:center;">❄️</span>',
        impersonator: '<span style="font-size:10px; line-height:1; display:inline-block; width:12px; text-align:center;">🎭</span>',
        socialClimber: '<span style="font-size:10px; line-height:1; display:inline-block; width:12px; text-align:center;">📈</span>',
        score2: '<span style="font-size:10px; line-height:1; display:inline-block; width:12px; text-align:center;">⭐</span>',
        gain2Money: '<span style="font-size:10px; line-height:1; display:inline-block; width:12px; text-align:center;">💸</span>',
        spike1: '<span style="font-size:10px; line-height:1; display:inline-block; width:12px; text-align:center;">🔥</span>',
    };

    function renderAbilityBadge(guest) {
        const ability = Game.getGuestAbility(guest);
        if (!ability) return '';
        const svg = ABILITY_PACKAGE_SVG[guest.ability.package] || '';
        if (!svg) return '';
        return `<span class="ability-icon-std" aria-label="${escapeHtml(ability.name)}" title="${escapeHtml(ability.name)}">${svg}</span>`;
    }


    // === Venue Scene Actors ===
    function getHouseEntryKey(entry, index) {
        if (entry && typeof entry === 'object' && entry.instanceId != null) return `i-${entry.instanceId}`;
        const guestId = entry && typeof entry === 'object' ? entry.guestId : entry;
        return `g-${guestId}-${index}`;
    }

    function invalidateVenueGeometryCache(who = null) {
        if (who === 'player' || who === 'rival') {
            venueGeometryCache[who].dirty = true;
            return;
        }
        venueGeometryCache.player.dirty = true;
        venueGeometryCache.rival.dirty = true;
    }

    function clampDoorPosition(position, bounds) {
        return {
            x: Math.max(8, Math.min(bounds.width - 8, position.x)),
            y: Math.max(8, Math.min(bounds.height - 8, position.y)),
        };
    }

    function computeDoorPosition(sceneEl, doorId, fallback, bounds) {
        const doorEl = document.getElementById(doorId);
        if (!sceneEl || !doorEl) return fallback;
        const sceneRect = sceneEl.getBoundingClientRect();
        const doorRect = doorEl.getBoundingClientRect();
        return clampDoorPosition({
            x: (doorRect.left - sceneRect.left) + (doorRect.width / 2),
            y: (doorRect.top - sceneRect.top) + (doorRect.height / 2),
        }, bounds);
    }

    function getDefaultEntryDoorPosition(who, bounds) {
        if (who === 'rival') {
            return clampDoorPosition({ x: bounds.width - 20, y: bounds.height - 18 }, bounds);
        }
        return clampDoorPosition({ x: bounds.width * 0.93, y: 12 }, bounds);
    }

    function getDefaultExitDoorPosition(who, bounds) {
        if (who === 'rival') {
            return clampDoorPosition({ x: 14, y: 14 }, bounds);
        }
        return clampDoorPosition({ x: 14, y: 14 }, bounds);
    }

    function getVenueGeometry(who) {
        const cached = venueGeometryCache[who];
        if (!cached) return null;
        if (!cached.dirty) return cached;

        const sceneEl = document.getElementById(`${who}-scene`);
        const bounds = {
            width: sceneEl?.clientWidth || 280,
            height: sceneEl?.clientHeight || 150,
        };
        const entryDoorId = who === 'player' ? 'player-door-card' : 'rival-door-card';
        const exitDoorId = who === 'player' ? 'player-exit-card' : 'rival-exit-card';
        const entryFallback = getDefaultEntryDoorPosition(who, bounds);
        const exitFallback = getDefaultExitDoorPosition(who, bounds);

        cached.bounds = bounds;
        if (who === 'rival') {
            cached.entryDoor = entryFallback;
            cached.exitDoor = exitFallback;
        } else {
            cached.entryDoor = computeDoorPosition(sceneEl, entryDoorId, entryFallback, bounds);
            cached.exitDoor = computeDoorPosition(sceneEl, exitDoorId, exitFallback, bounds);
        }
        cached.dirty = false;
        return cached;
    }

    function getSceneBounds(who) {
        return getVenueGeometry(who)?.bounds || null;
    }

    // Map a rect in background-image pixels to scene pixels, matching `center / cover`.
    function mapVenueImageRect(bounds, rect) {
        const scale = Math.max(bounds.width / VENUE_BG_SIZE.width, bounds.height / VENUE_BG_SIZE.height);
        const offsetX = (bounds.width - VENUE_BG_SIZE.width * scale) / 2;
        const offsetY = (bounds.height - VENUE_BG_SIZE.height * scale) / 2;
        return {
            x: offsetX + rect.x * scale,
            y: offsetY + rect.y * scale,
            width: rect.width * scale,
            height: rect.height * scale,
        };
    }

    // A random spot on the painted dance floor. Actor (x, y) sits ~16px above the sprite's feet.
    function pickDanceFloorSpot(bounds) {
        const floor = mapVenueImageRect(bounds, VENUE_BG_DANCE_FLOOR);
        return {
            behavior: 'dance',
            x: floor.x + floor.width * (0.1 + Math.random() * 0.8),
            y: floor.y + floor.height * (0.15 + Math.random() * 0.75) - 16,
        };
    }

    function isDancePartyActive(who) {
        return danceParty[who] > performance.now();
    }

    function placeElementAtRect(el, rect) {
        if (!el) return;
        el.style.left = `${rect.x}px`;
        el.style.top = `${rect.y}px`;
        el.style.width = `${rect.width}px`;
        el.style.height = `${rect.height}px`;
    }

    // Keep the sign button, floor lights and disco ball aligned with the cover-scaled art.
    function positionDanceSceneElements() {
        const sceneEl = document.getElementById('player-scene');
        if (!sceneEl || !sceneEl.clientWidth) return;
        const bounds = { width: sceneEl.clientWidth, height: sceneEl.clientHeight };
        const sign = mapVenueImageRect(bounds, VENUE_BG_DANCE_SIGN);
        placeElementAtRect(document.getElementById('player-dance-sign'), sign);
        placeElementAtRect(document.getElementById('player-dance-floor-fx'), mapVenueImageRect(bounds, VENUE_BG_DANCE_STAGE));
        const fxLayer = document.getElementById('player-dance-fx');
        if (fxLayer) {
            const ballSize = Math.max(18, sign.height * 0.95);
            fxLayer.style.setProperty('--ball-size', `${ballSize}px`);
            fxLayer.style.setProperty('--ball-x', `${sign.x + sign.width / 2 - ballSize / 2}px`);
            fxLayer.style.setProperty('--ball-y', `${Math.max(4, sign.y - ballSize - 8)}px`);
            fxLayer.style.setProperty('--sign-cx', `${sign.x + sign.width / 2}px`);
            fxLayer.style.setProperty('--sign-cy', `${sign.y + sign.height / 2}px`);
            const floor = mapVenueImageRect(bounds, VENUE_BG_DANCE_FLOOR);
            fxLayer.style.setProperty('--floor-cy', `${floor.y + floor.height / 2}px`);
        }
    }

    function spawnDanceConfetti(fxLayer, originX, originY) {
        const count = 42;
        for (let i = 0; i < count; i++) {
            const piece = document.createElement('span');
            piece.className = 'dance-confetti';
            const angle = (-Math.PI / 2) + (Math.random() - 0.5) * Math.PI * 1.5;
            const power = 50 + Math.random() * 90;
            piece.style.left = `${originX}px`;
            piece.style.top = `${originY}px`;
            piece.style.setProperty('--dx', `${Math.cos(angle) * power}px`);
            piece.style.setProperty('--dy', `${Math.sin(angle) * power}px`);
            piece.style.setProperty('--fall', `${60 + Math.random() * 90}px`);
            piece.style.setProperty('--spin', `${(Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 540)}deg`);
            piece.style.setProperty('--c', DANCE_CONFETTI_COLORS[i % DANCE_CONFETTI_COLORS.length]);
            piece.style.animationDelay = `${Math.random() * 120}ms`;
            if (i % 3 === 0) piece.classList.add('is-round');
            fxLayer.appendChild(piece);
            setTimeout(() => piece.remove(), 1900);
        }
    }

    function spawnDanceNote(fxLayer, bounds) {
        const floor = mapVenueImageRect(bounds, VENUE_BG_DANCE_FLOOR);
        const note = document.createElement('span');
        note.className = 'dance-note';
        note.textContent = DANCE_NOTE_SYMBOLS[Math.floor(Math.random() * DANCE_NOTE_SYMBOLS.length)];
        note.style.left = `${floor.x + floor.width * Math.random()}px`;
        note.style.top = `${floor.y + floor.height * Math.random()}px`;
        note.style.setProperty('--c', DANCE_CONFETTI_COLORS[Math.floor(Math.random() * DANCE_CONFETTI_COLORS.length)]);
        note.style.setProperty('--drift', `${(Math.random() - 0.5) * 30}px`);
        fxLayer.appendChild(note);
        setTimeout(() => note.remove(), 1500);
    }

    function showDanceBanner(fxLayer) {
        const banner = document.createElement('div');
        banner.className = 'dance-banner';
        banner.textContent = 'DANCE PARTY!';
        fxLayer.appendChild(banner);
        setTimeout(() => banner.remove(), 1900);
    }

    function startDanceParty(who) {
        if (isDancePartyActive(who)) return;
        const bounds = getSceneBounds(who);
        if (!bounds) return;
        danceParty[who] = performance.now() + DANCE_PARTY_MS;
        for (const actor of venueActors[who].values()) {
            if (actor.state === 'exiting' || actor.isArrivingPlaceholder) continue;
            const spot = pickDanceFloorSpot(bounds);
            actor.targetX = spot.x;
            actor.targetY = spot.y;
            setActorBehavior(actor, 'dance');
        }

        const sceneEl = document.getElementById(`${who}-scene`);
        const btn = document.getElementById(`${who}-dance-sign`);
        const label = btn?.querySelector('.dance-sign-label');
        const fxLayer = document.getElementById(`${who}-dance-fx`);
        positionDanceSceneElements();

        if (sceneEl) {
            sceneEl.style.setProperty('--party-ms', `${DANCE_PARTY_MS}ms`);
            sceneEl.classList.add('dance-party');
        }
        if (btn) {
            btn.disabled = true;
            btn.setAttribute('aria-label', 'Dance party in progress');
            btn.title = 'Dance party in progress';
            btn.classList.remove('is-ready');
        }
        if (label) label.textContent = 'PARTY!';
        try { navigator.vibrate?.([25, 40, 25]); } catch (_) { /* unsupported */ }

        let noteTimer = null;
        if (fxLayer && vfxEnabled) {
            const sign = mapVenueImageRect(bounds, VENUE_BG_DANCE_SIGN);
            spawnDanceConfetti(fxLayer, sign.x + sign.width / 2, sign.y + sign.height / 2);
            showDanceBanner(fxLayer);
            noteTimer = setInterval(() => spawnDanceNote(fxLayer, getSceneBounds(who) || bounds), 260);
        }

        setTimeout(() => {
            if (noteTimer) clearInterval(noteTimer);
            sceneEl?.classList.remove('dance-party');
            if (label) label.textContent = 'DANCE';
            if (btn) {
                btn.disabled = false;
                btn.setAttribute('aria-label', 'Start a dance party');
                btn.title = 'Start a dance party';
                btn.classList.add('is-ready');
                setTimeout(() => btn.classList.remove('is-ready'), 700);
            }
        }, DANCE_PARTY_MS);
        ensureActorLoop();
    }

    function setupDanceSignButton() {
        const btn = document.getElementById('player-dance-sign');
        const sceneEl = document.getElementById('player-scene');
        if (!btn || !sceneEl) return;
        btn.addEventListener('click', () => startDanceParty('player'));
        positionDanceSceneElements();
        if (typeof ResizeObserver === 'function') {
            new ResizeObserver(positionDanceSceneElements).observe(sceneEl);
        } else {
            window.addEventListener('resize', positionDanceSceneElements);
        }
    }

    function pickBehaviorTarget(who, sceneBounds = null) {
        const bounds = sceneBounds || getSceneBounds(who);
        if (!bounds) return { x: 120, y: 80, behavior: 'hang' };
        if (isDancePartyActive(who)) return pickDanceFloorSpot(bounds);
        const choices = [
            pickDanceFloorSpot(bounds),
            { behavior: 'drink', x: bounds.width * 0.78, y: bounds.height * 0.35 },
            { behavior: 'lounge', x: bounds.width * 0.24, y: bounds.height * 0.72 },
            { behavior: 'wander', x: bounds.width * (0.42 + Math.random() * 0.36), y: bounds.height * (0.56 + Math.random() * 0.28) },
        ];
        return choices[Math.floor(Math.random() * choices.length)];
    }

    function getEntryDoorPosition(who) {
        const bounds = getSceneBounds(who) || { width: 280, height: 150 };
        return getVenueGeometry(who)?.entryDoor || getDefaultEntryDoorPosition(who, bounds);
    }

    function getExitDoorPosition(who) {
        const bounds = getSceneBounds(who) || { width: 280, height: 150 };
        return getVenueGeometry(who)?.exitDoor || getDefaultExitDoorPosition(who, bounds);
    }

    function setupVenueGeometryInvalidation() {
        if (venueGeometryObserver) return;
        const invalidateAll = () => invalidateVenueGeometryCache();
        window.addEventListener('resize', invalidateAll);
        window.addEventListener('orientationchange', invalidateAll);

        venueGeometryObserver = new MutationObserver(() => invalidateAll());
        const observedRoots = [
            document.getElementById('game-screen'),
            document.getElementById('guest-phase-panel'),
            document.getElementById('phone-hud'),
            document.getElementById('desktop-hud'),
            document.getElementById('player-scene'),
            document.getElementById('rival-scene'),
        ].filter(Boolean);

        observedRoots.forEach((el) => {
            venueGeometryObserver.observe(el, {
                attributes: true,
                attributeFilter: ['class', 'style'],
                childList: true,
                subtree: false,
            });
        });
    }

    function ensureActorLoop() {
        if (actorAnimFrameId) return;
        actorLoopLastTs = performance.now();
        actorDeltaAccumulatorMs = 0;

        const animateActors = (ts) => {
            if (!actorAnimFrameId) return;
            const frameDelta = Math.min(100, Math.max(0, ts - actorLoopLastTs));
            actorLoopLastTs = ts;
            actorDeltaAccumulatorMs += frameDelta;

            while (actorDeltaAccumulatorMs >= ACTOR_STEP_MS) {
                stepVenueActors(ACTOR_STEP_MS);
                actorDeltaAccumulatorMs -= ACTOR_STEP_MS;
            }

            if (actorAnimFrameId) {
                actorAnimFrameId = requestAnimationFrame(animateActors);
            }
        };

        actorAnimFrameId = requestAnimationFrame(animateActors);
    }

    function stopActorLoop() {
        if (!actorAnimFrameId) return;
        cancelAnimationFrame(actorAnimFrameId);
        actorAnimFrameId = null;
        actorLoopLastTs = 0;
        actorDeltaAccumulatorMs = 0;
    }

    function clearVenueActors() {
        ['player', 'rival'].forEach((who) => {
            venueActors[who].clear();
            const layer = document.getElementById(`${who}-actors`);
            if (layer) layer.innerHTML = '';
        });
        stopActorLoop();
    }

    function syncVenueActors(who) {
        const player = who === 'player' ? gameState.player : gameState.rival;
        const layer = document.getElementById(`${who}-actors`);
        if (!layer || !player) return;
        const geometry = getVenueGeometry(who);
        const sceneBounds = geometry?.bounds || { width: 280, height: 150 };
        const entryDoor = geometry?.entryDoor || { x: sceneBounds.width * 0.93, y: 12 };
        const exitDoor = geometry?.exitDoor || { x: 14, y: 14 };
        const actors = venueActors[who];
        const wanted = new Set();
        const phaseAllowsGuests = gameState?.phase === 'guest';

        if (!phaseAllowsGuests) {
            for (const actor of actors.values()) {
                if (actor.state === 'exiting') continue;
                actor.state = 'exiting';
                setActorBehavior(actor, 'leaving');
                actor.targetX = exitDoor.x;
                actor.targetY = exitDoor.y;
                actor.el.classList.add('exiting');
            }
            ensureActorLoop();
            return;
        }

        const venue = Game.VENUES[player.venueId];
        const houseCapacity = Game.getHouseCapacity(venue, player);
        const visibleHouseEntries = getVisibleHouseEntries(player, houseCapacity);

        visibleHouseEntries.forEach((entry, idx) => {
            const guestId = entry.guestId || entry;
            const guest = Game.GUESTS[guestId];
            if (!guest) return;
            const key = getHouseEntryKey(entry, idx);
            wanted.add(key);
            let actor = actors.get(key);

            // If this guest was the arriving-in-grid guest last frame, promote that actor into house.
            const arrivingActor = actors.get('arriving-guest');
            if (!actor && arrivingActor && arrivingActor.guestId === guestId) {
                actors.set(key, arrivingActor);
                actors.delete('arriving-guest');
                actor = arrivingActor;
                actor.state = 'active';
                actor.waitUntilMs = 0;
                actor.isArrivingPlaceholder = false;
                actor.el.classList.remove('entering', 'exiting', 'leaving');
                const target = pickBehaviorTarget(who, sceneBounds);
                actor.targetX = target.x;
                actor.targetY = target.y;
                setActorBehavior(actor, target.behavior);
            }

            if (!actor) {
                const target = pickBehaviorTarget(who, sceneBounds);
                const spawn = entryDoor;
                const el = document.createElement('div');
                el.className = 'venue-actor entering';
                el.innerHTML = getActorHtml(guestId);
                el.title = `${guest.name} • entering`;
                layer.appendChild(el);
                actor = {
                    el,
                    spriteEl: el.querySelector('.actor-sprite'),
                    x: spawn.x,
                    y: spawn.y,
                    targetX: target.x,
                    targetY: target.y,
                    behavior: target.behavior,
                    state: 'active',
                    t: Math.random() * Math.PI * 2,
                    guestName: guest.name,
                    guestId,
                    frame: 0,
                    frameMs: 0,
                    skipTickCounter: 0,
                };
                setActorTransform(actor, spawn.x, spawn.y);
                actors.set(key, actor);
                setTimeout(() => el.classList.remove('entering'), 320);
            } else if (actor.state === 'exiting') {
                actor.state = 'active';
                actor.el.classList.remove('exiting', 'leaving');
                const target = pickBehaviorTarget(who, sceneBounds);
                actor.targetX = target.x;
                actor.targetY = target.y;
                setActorBehavior(actor, target.behavior);
            }

            actor.guestId = guestId;
            actor.guestName = guest.name;

            if (actor.state === 'active' && Math.random() < 0.03) {
                const target = pickBehaviorTarget(who, sceneBounds);
                actor.targetX = target.x;
                actor.targetY = target.y;
                setActorBehavior(actor, target.behavior);
            }
            setActorTitle(actor);
        });

        if (player.arrivingGuest) {
            const guestId = player.arrivingGuest;
            const guest = Game.GUESTS[guestId];
            if (guest) {
                const key = 'arriving-guest';
                wanted.add(key);
                let actor = actors.get(key);
                const nowMs = performance.now();
                const waitingTarget = {
                    x: Math.max(12, Math.min(sceneBounds.width - 12, entryDoor.x - 24)),
                    y: Math.max(14, Math.min(sceneBounds.height - 12, entryDoor.y + 22)),
                };

                if (!actor) {
                    const el = document.createElement('div');
                    el.className = 'venue-actor entering';
                    el.innerHTML = getActorHtml(guestId);
                    el.title = `${guest.name} • arriving`;
                    layer.appendChild(el);
                    actor = {
                        el,
                        spriteEl: el.querySelector('.actor-sprite'),
                        x: entryDoor.x,
                        y: entryDoor.y,
                        targetX: waitingTarget.x,
                        targetY: waitingTarget.y,
                        behavior: 'lounge',
                        state: 'active',
                        t: Math.random() * Math.PI * 2,
                        guestName: guest.name,
                        guestId,
                        frame: 0,
                        frameMs: 0,
                        skipTickCounter: 0,
                        waitUntilMs: nowMs + ARRIVING_ACTOR_WAIT_MS,
                        isArrivingPlaceholder: true,
                    };
                    setActorTransform(actor, entryDoor.x, entryDoor.y);
                    actors.set(key, actor);
                    setTimeout(() => el.classList.remove('entering'), 320);
                } else {
                    const guestChanged = actor.guestId !== guestId;
                    if (actor.state === 'exiting') {
                        actor.state = 'active';
                        actor.el.classList.remove('exiting', 'leaving');
                    }
                    if (guestChanged) {
                        actor.guestId = guestId;
                        actor.guestName = guest.name;
                        actor.waitUntilMs = nowMs + ARRIVING_ACTOR_WAIT_MS;
                        actor.isArrivingPlaceholder = true;
                        actor.x = entryDoor.x;
                        actor.y = entryDoor.y;
                        actor.targetX = waitingTarget.x;
                        actor.targetY = waitingTarget.y;
                        actor.skipTickCounter = 0;
                        setActorTransform(actor, entryDoor.x, entryDoor.y);
                        actor.el.classList.add('entering');
                        setTimeout(() => actor?.el?.classList.remove('entering'), 320);
                    }
                }

                actor.guestId = guestId;
                actor.guestName = guest.name;

                const shouldWaitAtDoor = (actor.waitUntilMs || 0) > nowMs;
                if (shouldWaitAtDoor) {
                    actor.targetX = waitingTarget.x;
                    actor.targetY = waitingTarget.y;
                    setActorBehavior(actor, 'lounge');
                } else if (actor.behavior === 'lounge' || Math.hypot(actor.targetX - actor.x, actor.targetY - actor.y) <= 2) {
                    actor.isArrivingPlaceholder = false;
                    const roamingTarget = pickBehaviorTarget(who, sceneBounds);
                    actor.targetX = roamingTarget.x;
                    actor.targetY = roamingTarget.y;
                    setActorBehavior(actor, roamingTarget.behavior);
                }
                setActorTitle(actor);
            }
        }

        for (const [key, actor] of actors.entries()) {
            if (!wanted.has(key) && actor.state !== 'exiting') {
                actor.state = 'exiting';
                setActorBehavior(actor, 'leaving');
                actor.targetX = exitDoor.x;
                actor.targetY = exitDoor.y;
                actor.el.classList.add('exiting');
            }
        }

        ensureActorLoop();
    }

    function queueVenueActorExit(who, guestId) {
        const actors = venueActors[who];
        if (!actors || !actors.size) return false;

        const candidates = [];
        for (const [key, actor] of actors.entries()) {
            if (actor.state === 'exiting') continue;
            if (guestId && actor.guestId !== guestId) continue;
            candidates.push([key, actor]);
        }
        if (!candidates.length) return false;

        // Prefer established house actors over the transient arriving placeholder.
        candidates.sort((a, b) => {
            const aArriving = a[0] === 'arriving-guest' ? 1 : 0;
            const bArriving = b[0] === 'arriving-guest' ? 1 : 0;
            return aArriving - bArriving;
        });

        const [, actor] = candidates[0];
        const exitTarget = getExitDoorPosition(who);
        actor.state = 'exiting';
        setActorBehavior(actor, 'leaving');
        actor.targetX = exitTarget.x;
        actor.targetY = exitTarget.y;
        actor.el.classList.add('exiting');
        ensureActorLoop();
        return true;
    }

    // Micro-VFX puff symbols per behavior
    const PUFF_SYMBOLS = {
        dance: '\u266A',   // ♪
        drink: '\u2615',   // ☕ (cup)
        lounge: '\uD83D\uDCA4', // 💤 (zzz)
    };
    // Performance flag: disable micro-VFX on low-end devices or via prefers-reduced-motion
    let vfxEnabled = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function spawnActorPuff(actor) {
        if (!vfxEnabled || !actor.el || !actor.el.parentNode) return;
        const sym = PUFF_SYMBOLS[actor.behavior];
        if (!sym) return;
        const puff = document.createElement('span');
        puff.className = 'actor-puff';
        puff.textContent = sym;
        actor.el.appendChild(puff);
        setTimeout(() => puff.remove(), 300);
    }

    function spawnTroublePuff(actorEl) {
        if (!vfxEnabled || !actorEl || !actorEl.parentNode) return;
        const puff = document.createElement('span');
        puff.className = 'actor-puff';
        puff.textContent = '\u{1F4A2}'; // 💢
        puff.style.color = '#ff5c5c';
        actorEl.appendChild(puff);
        setTimeout(() => puff.remove(), 300);
    }

    function stepVenueActors(deltaMs = ACTOR_STEP_MS) {
        const deltaScale = deltaMs / ACTOR_BASE_STEP_MS;
        ['player', 'rival'].forEach((who) => {
            const actors = venueActors[who];
            const bounds = getSceneBounds(who);
            if (!bounds) return;
            setSceneHeavyMode(who, actors.size);
            const removeKeys = [];
            const transformWrites = [];

            actors.forEach((actor, key) => {
                const clampedX = Math.max(8, Math.min(bounds.width - 24, actor.x));
                const clampedY = Math.max(8, Math.min(bounds.height - 36, actor.y));
                const offscreen = clampedX <= 8 || clampedX >= bounds.width - 24 || clampedY <= 8 || clampedY >= bounds.height - 36;
                actor.skipTickCounter = (actor.skipTickCounter || 0) + 1;

                if (actor.state !== 'exiting' && actor.isArrivingPlaceholder) {
                    const nowMs = performance.now();
                    if ((actor.waitUntilMs || 0) <= nowMs) {
                        actor.isArrivingPlaceholder = false;
                        actor.waitUntilMs = 0;
                        const roamingTarget = pickBehaviorTarget(who, bounds);
                        actor.targetX = roamingTarget.x;
                        actor.targetY = roamingTarget.y;
                        setActorBehavior(actor, roamingTarget.behavior);
                    }
                }

                const dx = actor.targetX - actor.x;
                const dy = actor.targetY - actor.y;
                const dist = Math.hypot(dx, dy);
                const stationary = dist <= 1 && actor.state !== 'exiting';
                const skipEvery = offscreen ? ACTOR_OFFSCREEN_SKIP_FRAMES : ACTOR_IDLE_SKIP_FRAMES;
                if (stationary && (actor.skipTickCounter % skipEvery !== 0)) {
                    return;
                }

                if (dist > 1) {
                    const maxSpeed = actor.state === 'exiting' ? ACTOR_MAX_SPEED + 1.2 : ACTOR_MAX_SPEED;
                    const speed = Math.min(maxSpeed, ACTOR_MIN_SPEED + dist * ACTOR_DISTANCE_SPEED_FACTOR) * deltaScale;
                    actor.x += (dx / dist) * speed;
                    actor.y += (dy / dist) * speed;
                } else if (actor.state === 'exiting') {
                    actor.el.classList.add('leaving');
                    removeKeys.push(key);
                } else if (!actor.isArrivingPlaceholder && Math.random() < 0.025) {
                    const target = pickBehaviorTarget(who, bounds);
                    actor.targetX = target.x;
                    actor.targetY = target.y;
                    setActorBehavior(actor, target.behavior);
                }

                // Spawn micro-VFX puffs occasionally when idle at target
                const puffChance = actor.behavior === 'dance' && isDancePartyActive(who) ? 0.06 : 0.008;
                if (actor.state !== 'exiting' && dist <= 1 && Math.random() < puffChance) {
                    spawnActorPuff(actor);
                }

                // --- Sprite frame animation ---
                const isMoving = dist > 2;
                actor.frameMs = (actor.frameMs || 0) + deltaMs;
                if (actor.frameMs >= 300) {
                    actor.frameMs = 0;
                    actor.frame = (actor.frame || 0) === 0 ? 1 : 0; // toggle 0/1
                }
                // Frame index: idle = 0-1, walk = 2-3
                const spriteFrame = isMoving ? (2 + actor.frame) : actor.frame;
                const spriteEl = actor.spriteEl;
                if (spriteEl && spriteEl.style) {
                    spriteEl.style.backgroundPosition = `-${spriteFrame * SPRITE_W * SPRITE_SCALE}px 0`;
                }

                actor.t += (actor.state === 'exiting' ? 0.06 : 0.18) * deltaScale;
                const bob = actor.state === 'exiting' ? 0 : Math.sin(actor.t) * 1.5;
                const renderX = Math.max(8, Math.min(bounds.width - 24, actor.x));
                const renderY = Math.max(8, Math.min(bounds.height - 36, actor.y + bob));
                if (actor.renderX !== renderX || actor.renderY !== renderY) {
                    transformWrites.push([actor, renderX, renderY]);
                }
            });

            transformWrites.forEach(([actor, x, y]) => setActorTransform(actor, x, y));

            removeKeys.forEach((key) => {
                const actor = actors.get(key);
                if (!actor) return;
                const el = actor.el;
                setTimeout(() => el.remove(), 220);
                actors.delete(key);
            });
        });

        if (!venueActors.player.size && !venueActors.rival.size) stopActorLoop();
    }


    // === Guest Slot Rendering ===

    // Animation hints set before renderHouseGrid so the FLIP system can
    // coordinate arriving→house and house→exit transitions.
    let _slotAnimHints = null;

    function captureSlotPositions(slotsEl) {
        if (!slotsEl) return new Map();
        const positions = new Map();
        slotsEl.querySelectorAll('.occupied-slot[data-render-key]').forEach((slotEl) => {
            const key = slotEl.dataset.renderKey;
            if (!key) return;
            positions.set(key, slotEl.getBoundingClientRect());
        });
        return positions;
    }

    function animateSlotReflow(slotsEl, previousPositions) {
        if (!slotsEl || !previousPositions || previousPositions.size === 0) return;
        const hints = _slotAnimHints;
        _slotAnimHints = null;

        const occupiedSlots = [...slotsEl.querySelectorAll('.occupied-slot[data-render-key]')];

        // Build a set of new render keys so we can detect removed slots.
        const newKeys = new Set();
        occupiedSlots.forEach((el) => {
            if (el.dataset.renderKey) newKeys.add(el.dataset.renderKey);
        });

        // Find the old arriving key (if any) for arriving→house remapping.
        let oldArrivingKey = null;
        let oldArrivingRect = null;
        for (const [key, rect] of previousPositions) {
            if (key.startsWith('arriving:')) {
                oldArrivingKey = key;
                oldArrivingRect = rect;
                break;
            }
        }

        // Identify exited keys (in old positions but not in new DOM).
        const exitedKeys = [];
        for (const [key, rect] of previousPositions) {
            if (!newKeys.has(key) && !key.startsWith('arriving:')) {
                exitedKeys.push({ key, rect });
            }
        }

        const animatedSlots = [];

        // --- Animate existing & newly-admitted slots ---
        occupiedSlots.forEach((slotEl) => {
            const key = slotEl.dataset.renderKey;
            if (!key) return;
            let prev = previousPositions.get(key);
            // If this is an inst: key with no previous position, check if it
            // was the arriving guest that just got admitted into the house.
            if (!prev && key.startsWith('inst:') && oldArrivingRect && !suppressNextArrivingRemap) {
                prev = oldArrivingRect;
                oldArrivingRect = null; // consume it so we only remap once
            }
            if (!prev) return;
            const next = slotEl.getBoundingClientRect();
            const dx = prev.left - next.left;
            const dy = prev.top - next.top;
            if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
            slotEl.style.transition = 'none';
            slotEl.style.transform = `translate(${dx}px, ${dy}px)`;
            animatedSlots.push(slotEl);
        });

        // --- Create exit ghosts for pushed-out guests ---
        const exitGhosts = [];
        exitedKeys.forEach(({ key, rect }) => {
            // Try to resolve the guest ID from the render key (inst:N or house:id:idx).
            let resolvedGuestId = null;
            if (hints && hints.exitedGuestIds) {
                resolvedGuestId = hints.exitedGuestIds.shift();
            }
            if (!resolvedGuestId) {
                const m = key.match(/^house:([^:]+):/);
                if (m) resolvedGuestId = m[1];
            }
            if (!resolvedGuestId || !Game.GUESTS[resolvedGuestId]) return;

            const ghost = createGuestSlot(resolvedGuestId, false, { interactive: false });
            ghost.classList.add('exit-ghost', 'slot-animating');
            ghost.style.position = 'fixed';
            ghost.style.left = `${rect.left}px`;
            ghost.style.top = `${rect.top}px`;
            ghost.style.width = `${rect.width}px`;
            ghost.style.height = `${rect.height}px`;
            ghost.style.margin = '0';
            ghost.style.transition = 'none';
            ghost.style.transform = 'translate(0, 0)';
            document.body.appendChild(ghost);

            // Slide left and fade out.
            exitGhosts.push(ghost);
        });

        if (!animatedSlots.length && !exitGhosts.length) return;

        // Force the browser to commit snapped positions.
        void slotsEl.offsetHeight;

        // Phase 2: Enable transitions and clear transforms → everything slides at once.
        requestAnimationFrame(() => {
            animatedSlots.forEach((slotEl) => {
                slotEl.classList.add('slot-animating');
                slotEl.style.transition = '';
                slotEl.style.transform = '';
            });
            exitGhosts.forEach((ghost) => {
                ghost.style.transition = '';
                ghost.style.transform = 'translate(-60px, 0)';
                ghost.style.opacity = '0';
            });
        });

        const onDone = () => {
            animatedSlots.forEach((el) => el.classList.remove('slot-animating'));
            exitGhosts.forEach((el) => el.remove());
        };
        const first = animatedSlots[0] || exitGhosts[0];
        const cleanup = () => { first.removeEventListener('transitionend', handler); onDone(); };
        const handler = (e) => { if (e.propertyName === 'transform') cleanup(); };
        first.addEventListener('transitionend', handler);
        window.setTimeout(cleanup, 620);
    }

    function createGuestSlot(guestId, animate, options = {}) {
        const guest = Game.GUESTS[guestId];
        if (!guest) {
            const fallback = document.createElement('div');
            fallback.className = 'guest-slot occupied-slot tier-common';
            if (guestId != null) fallback.dataset.guestId = String(guestId);
            fallback.innerHTML = `
                <span class="slot-stat slot-heat">🔥0</span>
                <span class="slot-emoji">❓</span>
                <span class="slot-stat slot-money">0</span>
                <span class="slot-stat slot-points">0</span>
            `;
            fallback.title = 'Unknown guest';
            return fallback;
        }
        const el = document.createElement('div');
        el.className = `guest-slot occupied-slot tier-${guest.tier}`;
        el.dataset.guestId = guestId;
        if (animate) el.classList.add('entering');
        const guestVisualHtml = guest.isShopItem
            ? `<span class="slot-emoji" aria-label="${escapeHtml(guest.name)}">${guest.emoji}</span>`
            : `<button type="button" class="slot-emoji slot-sprite-btn${Game.getGuestAbility(guest)?.isActive ? ' has-ability' : ''}" aria-label="${escapeHtml(guest.name)} sprite" tabindex="-1">${getGuestCardSpriteHtml(guestId)}</button>`;
        el.innerHTML = `
            <span class="slot-stat slot-heat">${guest.heat}</span>
            ${guestVisualHtml}
            <span class="slot-stat slot-money">${guest.money}</span>
            ${renderAbilityBadge(guest)}
            <span class="slot-stat slot-points">${guest.points}</span>
        `;
        el.title = `${guest.name} - ${guest.desc}`;
        if (options.interactive !== false) {
            el.addEventListener('click', (e) => showTooltip(e, guestId, options));
        }
        return el;
    }

    function patchGuestSlotContent(slot, guestId) {
        if (!slot) return;
        if (slot.dataset.guestId === guestId) return;
        const fresh = createGuestSlot(guestId, false, { interactive: false });
        slot.className = fresh.className;
        slot.innerHTML = fresh.innerHTML;
        slot.title = fresh.title;
        slot.dataset.guestId = guestId;
    }

    function patchChildrenInOrder(parent, desiredChildren) {
        if (!parent) return;
        const wanted = new Set(desiredChildren);
        Array.from(parent.children).forEach((child) => {
            if (!wanted.has(child)) child.remove();
        });
        desiredChildren.forEach((child, index) => {
            const current = parent.children[index];
            if (current !== child) {
                parent.insertBefore(child, current || null);
            }
        });
    }

    function getVisibleHouseEntries(player, houseCapacity) {
        if (!player) return [];
        const entries = Array.isArray(player.house) ? player.house : [];
        if (entries.length <= houseCapacity) return entries;
        return entries.slice(entries.length - houseCapacity);
    }

    function bindHouseGridSlotDelegates() {
        ['player-slots', 'rival-slots'].forEach((id) => {
            const container = document.getElementById(id);
            if (!container || container.dataset.boundSlotDelegate === '1') return;
            container.dataset.boundSlotDelegate = '1';
            container.addEventListener('click', (e) => {
                const slot = e.target.closest('.occupied-slot[data-guest-id]');
                if (!slot || !container.contains(slot)) return;
                const who = id === 'player-slots' ? 'player' : 'rival';
                const guestId = slot.dataset.guestId;
                const source = slot.dataset.slotSource || 'house';
                const instanceId = slot.dataset.instanceId != null ? Number(slot.dataset.instanceId) : null;
                const abilityUsed = slot.dataset.abilityUsed === '1';

                if (who === 'player') {
                    if (targetingMode) {
                        if (source === 'house') {
                            if (instanceId != null && isValidTarget(instanceId)) {
                                handleTargetClick(guestId, instanceId);
                            }
                        } else if (source === 'arriving' && targetingMode.canTargetArriving) {
                            handleArrivingTargetClick();
                        }
                        return;
                    }

                    if (source === 'arriving') {
                        selectedGridGuest = { guestId, source: 'arriving' };
                    } else {
                        selectedGridGuest = { guestId, source: 'house', instanceId };
                    }
                    _lastGuestDetailKey = null;
                    refreshSelectedGridSlotVisual();
                    updateGuestDetail();
                    showTooltipForTarget(slot, guestId, { who: 'player', source, guestId, instanceId, abilityUsed });
                    return;
                }

                showTooltipForTarget(slot, guestId, { who: 'rival', source, guestId, abilityUsed });
            });
        });
    }

    function renderHouseGrid(who) {
        const player = who === 'player' ? gameState.player : gameState.rival;
        const slotsEl = document.getElementById(`${who}-slots`);
        if (!player || !slotsEl) return;

        const selectedKey = who === 'player' && selectedGridGuest
            ? `${selectedGridGuest.source}:${selectedGridGuest.guestId || ''}:${selectedGridGuest.instanceId ?? ''}`
            : 'none';
        const renderStateKey = `${getHouseRenderKey(player)}::target:${who === 'player' ? buildTargetingRenderKey() : 'none'}::selected:${selectedKey}`;
        if (houseRenderCacheKeys[who] === renderStateKey) {
            syncVenueActors(who);
            return;
        }
        houseRenderCacheKeys[who] = renderStateKey;

        const previousPositions = captureSlotPositions(slotsEl);
        const existingSlotsByKey = new Map();
        slotsEl.querySelectorAll('.occupied-slot[data-render-key]').forEach((slotEl) => {
            const key = slotEl.dataset.renderKey;
            if (key) existingSlotsByKey.set(key, slotEl);
        });
        const venue = Game.VENUES[player.venueId];

        const houseCapacity = Game.getHouseCapacity(venue, player);
        const stacked = houseCapacity > 5;
        if (stacked) {
            slotsEl.classList.add('has-stacked-slots');
        } else {
            slotsEl.classList.remove('has-stacked-slots');
        }

        // Collect all house slot elements (empty + guests) into an array
        const houseSlots = [];

        const visibleHouseEntries = getVisibleHouseEntries(player, houseCapacity);
        const targetingLookup = who === 'player' ? buildTargetingLookup(player) : null;

        // Count occupied slots: house + arriving guest (cap to capacity for empties)
        const occupiedCount = visibleHouseEntries.length + (player.arrivingGuest ? 1 : 0);

        // Empty slots
        for (let i = 0; i < houseCapacity - occupiedCount; i++) {
            const empty = document.createElement('div');
            empty.className = 'guest-slot empty-slot';
            houseSlots.push(empty);
        }

        // House guests oldest-to-newest but only up to capacity
        const guests = [...visibleHouseEntries].reverse();
        guests.forEach((entry, guestIndex) => {
            const guestId = entry.guestId || entry;
            const instanceId = typeof entry === 'string' ? null : entry.instanceId;
            const abilityUsed = typeof entry !== 'string' && !!entry.abilityUsed;
            const renderKey = instanceId != null ? `inst:${instanceId}` : `house:${guestId}:${guestIndex}`;
            const slot = existingSlotsByKey.get(renderKey) || createGuestSlot(guestId, false, { interactive: false });
            existingSlotsByKey.delete(renderKey);
            patchGuestSlotContent(slot, guestId);
            slot.classList.remove('ability-used', 'valid-target', 'dimmed-target', 'selected', 'just-entered', 'arriving-in-grid');
            slot.dataset.renderKey = renderKey;
            slot.dataset.guestId = guestId;
            slot.dataset.slotSource = 'house';
            if (instanceId != null) slot.dataset.instanceId = String(instanceId);
            else delete slot.dataset.instanceId;
            slot.dataset.abilityUsed = abilityUsed ? '1' : '0';
            if (abilityUsed) slot.classList.add('ability-used');
            if (who === 'player') {
                if (who === 'player' && instanceId != null && instanceId === playerFlashWindowInstanceId) slot.classList.add('just-entered');

                // Targeting mode: highlight valid targets, dim others
                if (targetingLookup?.enabled && instanceId != null) {
                    if (targetingLookup.validInstanceIds.has(instanceId)) {
                        slot.classList.add('valid-target');
                    } else {
                        slot.classList.add('dimmed-target');
                    }
                }

                if (!targetingMode && selectedGridGuest?.source === 'house' &&
                    selectedGridGuest.guestId === guestId &&
                    (selectedGridGuest.instanceId == null || selectedGridGuest.instanceId === instanceId)) {
                    slot.classList.add('selected');
                }
            }
            houseSlots.push(slot);
        });

        // Build arriving slot element (always anchored to main row)
        let arrivingSlot = null;
        if (player.arrivingGuest) {
            const arrivingGuestId = player.arrivingGuest;
            const renderKey = `arriving:${arrivingGuestId}`;
            const existingArrivingSlot = existingSlotsByKey.get(renderKey);
            const slot = existingArrivingSlot || createGuestSlot(arrivingGuestId, false, { interactive: false });
            const shouldAnimateArrivingEnter = !existingArrivingSlot;
            existingSlotsByKey.delete(renderKey);
            patchGuestSlotContent(slot, arrivingGuestId);
            slot.classList.remove('ability-used', 'valid-target', 'dimmed-target', 'selected', 'arriving-enter');
            slot.classList.add('arriving-in-grid');
            slot.dataset.renderKey = renderKey;
            slot.dataset.guestId = arrivingGuestId;
            slot.dataset.slotSource = 'arriving';
            delete slot.dataset.instanceId;
            const arrivingAbilityUsed = who === 'player' && !!player.arrivingAbilityUsed;
            slot.dataset.abilityUsed = arrivingAbilityUsed ? '1' : '0';
            if (who === 'player' && player.arrivingAbilityUsed) slot.classList.add('ability-used');
            if (who === 'player') {
                if (targetingLookup?.enabled) {
                    if (targetingLookup.canTargetArriving) {
                        slot.classList.add('valid-target');
                    } else {
                        slot.classList.add('dimmed-target');
                    }
                }
                if (!targetingMode && selectedGridGuest?.source === 'arriving' && selectedGridGuest.guestId === arrivingGuestId) {
                    slot.classList.add('selected');
                }
            }
            if (shouldAnimateArrivingEnter) {
                slot.classList.add('arriving-enter');
                const clearArrivingEnter = (event) => {
                    if (!event || event.animationName === 'guestArrive') {
                        slot.classList.remove('arriving-enter');
                        slot.removeEventListener('animationend', clearArrivingEnter);
                    }
                };
                slot.addEventListener('animationend', clearArrivingEnter);
                window.setTimeout(clearArrivingEnter, 420);
            }
            arrivingSlot = slot;
        }

        if (stacked) {
            // Combine house slots and arriving slot into a unified list so the
            // layout stays consistent before and after the door is closed.
            const allSlots = [...houseSlots];
            if (arrivingSlot) allSlots.push(arrivingSlot);

            let overflowRow = slotsEl.querySelector(':scope > .slots-overflow-row');
            let mainRow = slotsEl.querySelector(':scope > .slots-main-row');
            if (!overflowRow) {
                overflowRow = document.createElement('div');
                overflowRow.className = 'slots-overflow-row';
            }
            if (!mainRow) {
                mainRow = document.createElement('div');
                mainRow.className = 'slots-main-row';
            }
            patchChildrenInOrder(overflowRow, allSlots.slice(5));
            patchChildrenInOrder(mainRow, allSlots.slice(0, 5));
            patchChildrenInOrder(slotsEl, [overflowRow, mainRow]);
        } else {
            const linearSlots = [...houseSlots];
            if (arrivingSlot) linearSlots.push(arrivingSlot);
            patchChildrenInOrder(slotsEl, linearSlots);
        }

        existingSlotsByKey.forEach((slot) => slot.remove());

        animateSlotReflow(slotsEl, previousPositions);
        syncVenueActors(who);
    }

    function getHouseRenderKey(playerState) {
        if (!playerState) return '';
        const houseKey = (playerState.house || []).map((entry) => {
            if (!entry) return '';
            if (typeof entry === 'string') return entry;
            const guestId = entry.guestId || '';
            const abilityUsed = entry.abilityUsed ? 1 : 0;
            if (entry.instanceId == null) return `${guestId}:${abilityUsed}`;
            return `${guestId}:${entry.instanceId}:${abilityUsed}`;
        }).join('|');
        return `${houseKey}::arriving:${playerState.arrivingGuest || ''}:${playerState.arrivingAbilityUsed ? 1 : 0}`;
    }

    function buildTargetingRenderKey() {
        if (!targetingMode) return 'none';
        const targetKeys = Array.isArray(targetingMode.validTargets)
            ? targetingMode.validTargets.map((target) => {
                if (target?.instanceId != null) return `i:${target.instanceId}`;
                if (target?.index != null) return `x:${target.index}`;
                if (target?.guestId) return `g:${target.guestId}`;
                return '';
            }).filter(Boolean)
            : [];
        targetKeys.sort();
        return `${targetingMode.canTargetArriving ? 'arriving' : 'house'}|${targetKeys.join(',')}`;
    }

    function buildTargetingLookup(player) {
        if (!targetingMode || !player) {
            return { enabled: false, validInstanceIds: new Set(), canTargetArriving: false };
        }

        const validInstanceIds = new Set();
        const validIndexes = new Set();
        const validGuestIds = new Set();
        (targetingMode.validTargets || []).forEach((target) => {
            if (target?.instanceId != null) validInstanceIds.add(target.instanceId);
            if (target?.index != null) validIndexes.add(target.index);
            if (target?.guestId) validGuestIds.add(target.guestId);
        });

        (player.house || []).forEach((entry, index) => {
            if (!entry || typeof entry === 'string' || entry.instanceId == null) return;
            if (validIndexes.has(index) || validGuestIds.has(entry.guestId)) {
                validInstanceIds.add(entry.instanceId);
            }
        });

        return {
            enabled: true,
            validInstanceIds,
            canTargetArriving: !!targetingMode.canTargetArriving,
        };
    }

    function renderArrivingGuest(who) {
        const arrivingEl = document.getElementById(`${who}-arriving`);
        if (!arrivingEl) return;
        // Door-side arriving card intentionally hidden; arriving guest remains visible in the guest strip/detail panel.
        arrivingEl.innerHTML = '';
        arrivingEl.dataset.renderKey = '';
    }

    function getArrivalPingTarget(who, guestId = null) {
        const slotsEl = document.getElementById(`${who}-slots`);
        if (!slotsEl) return null;

        if (guestId) {
            const exactArriving = slotsEl.querySelector(`.occupied-slot.arriving-in-grid[data-guest-id="${guestId}"]`);
            if (exactArriving) return exactArriving;
        }

        const genericArriving = slotsEl.querySelector('.occupied-slot.arriving-in-grid');
        if (genericArriving) return genericArriving;

        if (guestId) {
            const houseMatches = [...slotsEl.querySelectorAll(`.occupied-slot[data-slot-source="house"][data-guest-id="${guestId}"]`)];
            if (houseMatches.length) return houseMatches[houseMatches.length - 1];
        }

        const houseSlots = [...slotsEl.querySelectorAll('.occupied-slot[data-slot-source="house"]')];
        return houseSlots.length ? houseSlots[houseSlots.length - 1] : null;
    }

    function getAbilityPingTarget(who, ping) {
        const slotsEl = document.getElementById(`${who}-slots`);
        if (!slotsEl || !ping) return null;

        if (ping.target === 'arriving') {
            return getArrivalPingTarget(who, ping.guestId || null);
        }

        if (ping.instanceId != null) {
            const byInstance = slotsEl.querySelector(`.occupied-slot[data-instance-id="${ping.instanceId}"]`);
            if (byInstance) return byInstance;
        }

        if (ping.guestId) {
            const houseMatches = [...slotsEl.querySelectorAll(`.occupied-slot[data-slot-source="house"][data-guest-id="${ping.guestId}"]`)];
            if (houseMatches.length) return houseMatches[houseMatches.length - 1];
        }

        return slotsEl.querySelector('.occupied-slot[data-slot-source="house"]');
    }

    function getHouseStructureKey(playerState) {
        if (!playerState) return '';
        const houseKey = (playerState.house || []).map((entry) => {
            if (!entry) return '';
            if (typeof entry === 'string') return entry;
            const guestId = entry.guestId || '';
            if (entry.instanceId == null) return `${guestId}`;
            return `${guestId}:${entry.instanceId}`;
        }).join('|');
        return `${houseKey}::arriving:${playerState.arrivingGuest || ''}`;
    }

    function syncAbilitySourceUsedState(who, playerState, selectedForAbility) {
        if (!playerState || !selectedForAbility) return;
        const slotsEl = document.getElementById(`${who}-slots`);
        if (!slotsEl) return;

        if (selectedForAbility.source === 'arriving') {
            const arrivingSlot = slotsEl.querySelector('.occupied-slot.arriving-in-grid');
            if (!arrivingSlot) return;
            const used = !!playerState.arrivingAbilityUsed;
            arrivingSlot.dataset.abilityUsed = used ? '1' : '0';
            arrivingSlot.classList.toggle('ability-used', used);
            return;
        }

        if (selectedForAbility.source !== 'house') return;

        let sourceEntry = null;
        if (selectedForAbility.instanceId != null) {
            sourceEntry = (playerState.house || []).find((entry) => typeof entry !== 'string' && entry.instanceId === selectedForAbility.instanceId) || null;
        }
        if (!sourceEntry && selectedForAbility.guestId) {
            sourceEntry = (playerState.house || []).find((entry) => {
                const id = typeof entry === 'string' ? entry : entry.guestId;
                return id === selectedForAbility.guestId;
            }) || null;
        }
        if (!sourceEntry || typeof sourceEntry === 'string') return;

        const sourceSlot = slotsEl.querySelector(`.occupied-slot[data-instance-id="${sourceEntry.instanceId}"]`)
            || slotsEl.querySelector(`.occupied-slot[data-slot-source="house"][data-guest-id="${sourceEntry.guestId}"]`);
        if (!sourceSlot) return;
        const used = !!sourceEntry.abilityUsed;
        sourceSlot.dataset.abilityUsed = used ? '1' : '0';
        sourceSlot.classList.toggle('ability-used', used);
    }

    function updateVenueStatus(who) {
        const player = who === 'player' ? gameState.player : gameState.rival;
        const statusEl = getHudNode(who === 'player' ? 'playerStatus' : 'rivalStatus', `${who}-status`);
        if (!statusEl) return;

        if (player.busted) {
            statusEl.textContent = 'BUSTED!';
            statusEl.className = 'venue-status busted';
        } else if (player.doorClosed) {
            statusEl.textContent = 'DOOR CLOSED';
            statusEl.className = 'venue-status closed';
        } else if (player.arrivingGuest) {
            statusEl.textContent = '';
            statusEl.className = 'venue-status';
        } else {
            statusEl.textContent = '';
            statusEl.className = 'venue-status';
        }
    }

    function animateDoorOpen(who) {
        const doorId = who === 'player' ? 'player-door-card' : 'rival-door-card';
        const doorEl = document.getElementById(doorId);
        if (!doorEl) return;
        doorEl.classList.remove('door-opening');
        void doorEl.offsetWidth; // reflow to restart animation
        doorEl.classList.add('door-opening');
        setTimeout(() => doorEl.classList.remove('door-opening'), 360);
    }

    function showExitStamp(who) {
        const exitId = who === 'player' ? 'player-exit-card' : 'rival-exit-card';
        const exitEl = document.getElementById(exitId);
        if (!exitEl) return;
        const stamp = document.createElement('span');
        stamp.className = 'exit-stamp';
        stamp.textContent = 'EXIT';
        exitEl.appendChild(stamp);
        setTimeout(() => stamp.remove(), 280);
    }

    function animateExitGuest(who, guestId) {
        if (Array.isArray(guestId)) {
            guestId.forEach((id) => animateExitGuest(who, id));
            return;
        }

        // Show exit stamp briefly
        showExitStamp(who);

        // Move matching venue actor to exit door before it disappears.
        queueVenueActorExit(who, guestId);

        // Queue a hint so the FLIP system creates a coordinated exit ghost
        // when renderHouseGrid runs. The old ghost code is no longer needed
        // because animateSlotReflow detects removed render keys and creates
        // sliding exit ghosts automatically.
        if (!_slotAnimHints) _slotAnimHints = {};
        if (!_slotAnimHints.exitedGuestIds) _slotAnimHints.exitedGuestIds = [];
        if (guestId) _slotAnimHints.exitedGuestIds.push(typeof guestId === 'object' ? guestId.guestId || guestId : guestId);
    }

    function getPlayerFlashWindowEntry() {
        if (!gameState || playerFlashWindowInstanceId == null) return null;
        return gameState.player.house.find((entry) => typeof entry !== 'string' && entry.instanceId === playerFlashWindowInstanceId) || null;
    }

    function getEntryActivatableAbility(entry) {
        if (!entry || typeof entry === 'string') return null;
        if (entry.copiedAbility) return entry.copiedAbility;
        const guest = Game.GUESTS[entry.guestId];
        const ability = Game.getGuestAbility(guest);
        if (!ability?.isActive) return null;
        return ability;
    }

    function isPlayerFlashAvailable() {
        const entry = getPlayerFlashWindowEntry();
        if (!entry) return false;
        return !!(getEntryActivatableAbility(entry) && !entry.abilityUsed && !gameState.player.doorClosed && !gameState.player.busted);
    }

    function isPlayerDoorAbilityAvailable() {
        if (!gameState) return false;
        const { player } = gameState;
        if (!player.arrivingGuest || player.doorClosed || player.busted) return false;
        const guest = Game.GUESTS[player.arrivingGuest];
        return !!(Game.getGuestAbility(guest)?.isActive && !player.arrivingAbilityUsed);
    }

    function getSelectedPlayerHouseEntry() {
        if (!gameState || selectedGridGuest?.source !== 'house') return null;
        return gameState.player.house.find((entry) => {
            if (typeof entry === 'string') return false;
            if (selectedGridGuest.instanceId != null) {
                return entry.instanceId === selectedGridGuest.instanceId;
            }
            return entry.guestId === selectedGridGuest.guestId;
        }) || null;
    }

    function isSelectedPlayerHouseAbilityAvailable() {
        const entry = getSelectedPlayerHouseEntry();
        if (!entry) return false;
        return !!(getEntryActivatableAbility(entry) && !entry.abilityUsed && !gameState.player.doorClosed && !gameState.player.busted);
    }

    function getSelectedPlayerAbilityTarget() {
        if (!gameState) return null;
        syncSelectedGridGuest();

        if (selectedGridGuest?.source === 'house') {
            const entry = getSelectedPlayerHouseEntry();
            if (!entry) return null;
            return { source: 'house', guestId: entry.guestId, instanceId: entry.instanceId };
        }

        if (isPlayerDoorAbilityAvailable()) {
            return { source: 'arriving', guestId: gameState.player.arrivingGuest };
        }

        return null;
    }

    function isSelectedPlayerAbilityAvailable() {
        if (!gameState || gameState.player.doorClosed || gameState.player.busted) return false;
        const target = getSelectedPlayerAbilityTarget();
        if (!target) return false;
        if (target.source === 'house') return isSelectedPlayerHouseAbilityAvailable();
        return isPlayerDoorAbilityAvailable();
    }

    function buildAbilityTargetFromOptions(options = {}) {
        if (!gameState) return null;
        if (options.source === 'house' && (options.guestId || options.instanceId != null)) {
            const entry = gameState.player.house.find((houseEntry) => {
                if (typeof houseEntry === 'string') return false;
                if (options.instanceId != null) {
                    return houseEntry.instanceId === options.instanceId;
                }
                return houseEntry.guestId === options.guestId;
            });
            if (!entry || !getEntryActivatableAbility(entry) || entry.abilityUsed) return null;
            return { source: 'house', guestId: entry.guestId, instanceId: entry.instanceId };
        }

        if (options.source === 'arriving' && options.guestId === gameState.player.arrivingGuest && isPlayerDoorAbilityAvailable()) {
            return { source: 'arriving', guestId: options.guestId };
        }

        return null;
    }

    // ── Targeting Mode ──────────────────────────────────────────────
    let _targetingDismissListener = null;

    function enterTargetingMode(abilitySource, validTargets, abilityName, canTargetArriving) {
        targetingMode = { abilitySource, validTargets, abilityName, canTargetArriving: !!canTargetArriving };
        removeTooltip();
        renderHouseGrid('player');
        // Dismiss targeting on click outside guest slots
        setTimeout(() => {
            _targetingDismissListener = (e) => {
                if (!targetingMode) {
                    document.removeEventListener('click', _targetingDismissListener);
                    _targetingDismissListener = null;
                    return;
                }
                const slot = e.target.closest('.guest-slot');
                if (!slot) {
                    exitTargetingMode();
                }
            };
            document.addEventListener('click', _targetingDismissListener);
        }, 0);
    }

    function exitTargetingMode() {
        targetingMode = null;
        if (_targetingDismissListener) {
            document.removeEventListener('click', _targetingDismissListener);
            _targetingDismissListener = null;
        }
        renderHouseGrid('player');
    }

    function isValidTarget(instanceId) {
        if (!targetingMode) return false;
        const entry = gameState.player.house.find(
            (e) => typeof e !== 'string' && e.instanceId === instanceId
        );
        if (!entry) return false;
        return targetingMode.validTargets.some((t) => t.guestId === entry.guestId || t.index === gameState.player.house.indexOf(entry));
    }

    function handleTargetClick(guestId, instanceId) {
        if (!targetingMode) return;
        const abilitySource = { ...targetingMode.abilitySource, targetInstanceId: instanceId };
        exitTargetingMode();
        runAbility('player', abilitySource);
    }

    function handleArrivingTargetClick() {
        if (!targetingMode) return;
        const abilitySource = { ...targetingMode.abilitySource, targetArriving: true };
        exitTargetingMode();
        runAbility('player', abilitySource);
    }

    function setGuestPhaseControls({ canAdmit = false, canClose = false, canFlash = false } = {}) {
        const entryDoors = [
            getHudNode('playerDoor', 'player-door'),
            getHudNode('playerDoorCard', 'player-door-card'),
        ].filter(Boolean);
        const exitDoors = [
            getHudNode('playerExit', 'player-exit'),
            getHudNode('playerExitCard', 'player-exit-card'),
        ].filter(Boolean);
        entryDoors.forEach((entryDoor) => {
            entryDoor.classList.toggle('door-action-disabled', !canAdmit);
            entryDoor.setAttribute('aria-disabled', canAdmit ? 'false' : 'true');
        });
        exitDoors.forEach((exitDoor) => {
            exitDoor.classList.toggle('door-action-disabled', !canClose);
            exitDoor.setAttribute('aria-disabled', canClose ? 'false' : 'true');
        });

        // Tooltip ability button state is decided when the tooltip opens based on
        // the hovered/selected guest context. Avoid overriding it here with
        // panel-level selection state, which can incorrectly disable arriving
        // guest abilities.
    }

    // === Guest Detail Panel ===
    function updateGuestDetail() {
        if (!gameState) return;
        const p = gameState.player;
        syncSelectedGridGuest();
        const selectedGuestId = selectedGridGuest?.guestId || p.arrivingGuest;
        const selectedGuestSource = selectedGridGuest?.source || 'arriving';
        refreshSelectedGridSlotVisual();
        // Avoid re-rendering if player's arriving state and visible stats haven't changed
        const key = `${p.arrivingGuest || ''}|${p.doorClosed}|${p.busted}|${p.heat}|${p.roundMoney}|${p.roundPoints}|${selectedGuestId || ''}|${selectedGuestSource}`;
        if (key === _lastGuestDetailKey) return;
        _lastGuestDetailKey = key;

        if (!p.arrivingGuest || p.doorClosed || p.busted) {
            setGuestPhaseControls({ canAdmit: false, canClose: false, canFlash: false });
            return;
        }

        const canUseSelectedAbility = isSelectedPlayerAbilityAvailable();

        setGuestPhaseControls({ canAdmit: true, canClose: true, canFlash: canUseSelectedAbility });
    }

    // === Tooltip ===
    function showTooltipForTarget(target, guestId, options = {}) {
        if (!target) return;
        removeTooltip();
        const guest = Game.GUESTS[guestId];
        if (!guest) return;
        const el = document.createElement('div');
        el.className = 'guest-tooltip';

        const tooltipWho = options.who || 'rival';
        const tooltipAbilityTarget = tooltipWho === 'player' ? buildAbilityTargetFromOptions(options) : null;
        const houseEntry = tooltipWho === 'player' && options.source === 'house'
            ? gameState?.player?.house?.find((entry) => typeof entry !== 'string' && (
                options.instanceId != null ? entry.instanceId === options.instanceId : entry.guestId === options.guestId
            ))
            : null;
        const activatableAbility = houseEntry ? getEntryActivatableAbility(houseEntry) : null;
        const baseAbility = Game.getGuestAbility(guest);
        const displayAbility = activatableAbility || baseAbility;
        const isAbilityUsed = !!options.abilityUsed;
        const canTriggerAbility = !!tooltipAbilityTarget && !isAbilityUsed;

        let abilityHTML = '';
        if (displayAbility) {
            const abilityStyle = isAbilityUsed ? ' style="opacity:0.5"' : '';
            const abilityIcon = ABILITY_PACKAGE_SVG[displayAbility.iconKey] || '';
            abilityHTML = `<div class="tt-ability"${abilityStyle}>${abilityIcon} ${escapeHtml(displayAbility.rulesText || '')}</div>`;
        }

        // Only show ability button if the guest has an activatable (flash) ability
        const hasActivatableAbility = houseEntry
            ? !!activatableAbility
            : (options.source === 'arriving' && !!Game.getGuestAbility(guest)?.isActive);
        let abilityBtnHTML = '';
        if (tooltipWho === 'player' && hasActivatableAbility) {
            if (isAbilityUsed) {
                abilityBtnHTML = `<button class="btn btn-ability tt-ability-btn" id="btn-tooltip-ability" disabled>Used</button>`;
            } else {
                abilityBtnHTML = `<button class="btn btn-ability tt-ability-btn" id="btn-tooltip-ability" ${canTriggerAbility ? '' : 'disabled'}>Ability</button>`;
            }
        }

        el.innerHTML = `
            <div class="tt-name">${getTagIconsHtml(guest)} ${guest.name}</div>
            <div class="tt-stats-row">
                <div class="tt-stats">
                    <span class="stat-money">💵${guest.money}</span>
                    <span class="stat-points">⭐${guest.points}</span>
                    <span class="stat-heat">🔥${guest.heat}</span>
                </div>
                ${abilityBtnHTML}
            </div>
            ${abilityHTML}
        `;

        document.body.appendChild(el);
        tooltipEl = el;

        // Position
        const rect = target.getBoundingClientRect();
        let left = rect.left + rect.width / 2 - 80;
        let top = rect.top - el.offsetHeight - 8;
        if (top < 10) top = rect.bottom + 8;
        if (left < 10) left = 10;
        if (left + el.offsetWidth > window.innerWidth - 10) {
            left = window.innerWidth - el.offsetWidth - 10;
        }
        el.style.left = left + 'px';
        el.style.top = top + 'px';

        const tooltipAbilityBtn = el.querySelector('#btn-tooltip-ability');
        if (tooltipAbilityBtn) {
            tooltipAbilityBtn.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                handleAbility(tooltipAbilityTarget);
            });
        }

        // Dismiss on click anywhere outside the tooltip
        // Defer listener attachment to allow current click to finish
        setTimeout(() => {
            const dismissTooltip = (clickEvent) => {
                // Guard against stale document listeners from previous tooltips.
                if (tooltipEl !== el) {
                    document.removeEventListener('click', dismissTooltip);
                    return;
                }
                if (!el.contains(clickEvent.target)) {
                    removeTooltip();
                    document.removeEventListener('click', dismissTooltip);
                }
            };
            document.addEventListener('click', dismissTooltip);
        }, 0);
    }

        function showTooltip(e, guestId, options = {}) {
        e.stopPropagation();
        showTooltipForTarget(e.currentTarget || e.target, guestId, options);
    }

    function removeTooltip() {
        if (tooltipEl) {
            tooltipEl.remove();
            tooltipEl = null;
        }
    }

    function dismissInfoPanelPopup() {
        removeTooltip();
        closeGuestAbilityPopup();
    }

    function showIconTooltip(e, text, sticky = false) {
        removeIconTooltip();
        const el = document.createElement('div');
        el.className = 'effect-tooltip';
        el.textContent = text;
        document.body.appendChild(el);
        iconTooltipEl = el;

        const target = e?.currentTarget || e?.target;
        if (!target) return;
        const rect = target.getBoundingClientRect();
        const left = Math.min(window.innerWidth - el.offsetWidth - 10, Math.max(10, rect.left - 10));
        const top = Math.max(10, rect.top - el.offsetHeight - 8);
        el.style.left = `${left}px`;
        el.style.top = `${top}px`;

        if (!sticky) {
            setTimeout(removeIconTooltip, 1600);
        }
    }

    function removeIconTooltip() {
        if (iconTooltipEl) {
            iconTooltipEl.remove();
            iconTooltipEl = null;
        }
    }


    function tryPurchaseFromShop(guestId, guestName, wrapper) {
        if (!guestId || !gameState || gameState.phase !== 'buy') return false;

        if (isMultiplayer() && multiplayerRole === 'join') {
            multiplayerSession?.publish('request-action', { action: 'buy', actor: 'rival', guestId });
            showFeedback(`Bought ${guestName}!`, 'money', 1500, 'player');
            if (wrapper) {
                wrapper.classList.add('purchase-confirmed');
                setTimeout(() => wrapper.classList.remove('purchase-confirmed'), 240);
            }
            return true;
        }

        if (!Game.buyGuest(gameState.player, guestId)) return false;

        showFeedback(`Bought ${guestName}!`, 'money', 1500, 'player');
        if (wrapper) {
            wrapper.classList.add('purchase-confirmed');
            setTimeout(() => wrapper.classList.remove('purchase-confirmed'), 240);
        }
        renderShop();
        updateHUD();
        publishState();
        return true;
    }

    function updateShopInspectToggle() {
        const toggle = document.getElementById('shop-inspect-toggle');
        if (!toggle) return;
        toggle.setAttribute('aria-pressed', shopInspectMode ? 'true' : 'false');
    }

    function activateShopInspectMode() {
        if (shopInspectMode) return;
        shopInspectMode = true;
        updateShopInspectToggle();
    }

    function deactivateShopInspectMode() {
        if (!shopInspectMode) return;
        shopInspectMode = false;
        updateShopInspectToggle();
        removeTooltip();
    }

    function bindShopCardInteractions(el, guestId, canAfford) {
        if (!el || !guestId) return;
        const guest = Game.GUESTS[guestId];
        const holdMs = 550;

        let pressTimer = null;
        let consumedPress = false;
        let activePointerId = null;
        let pressActive = false;

        const clearPressState = (options = {}) => {
            const releasePointer = options.releasePointer !== false;
            if (pressTimer) {
                clearTimeout(pressTimer);
                pressTimer = null;
            }
            pressActive = false;
            if (releasePointer) {
                activePointerId = null;
            }
            el.classList.remove('inspect-arming');
        };

        const startPress = () => {
            consumedPress = false;
            clearPressState({ releasePointer: false });
            pressActive = true;
            el.classList.add('inspect-arming');
            pressTimer = setTimeout(() => {
                pressTimer = null;
                if (!pressActive) return;
                consumedPress = true;
                pressActive = false;
                el.classList.remove('inspect-arming');
                if (shopInspectMode) {
                    deactivateShopInspectMode();
                } else {
                    activateShopInspectMode();
                    showTooltipForTarget(el, guestId, { who: 'shop', source: 'shop' });
                }
            }, holdMs);
        };

        const endPress = () => {
            clearPressState();
        };

        el.addEventListener('click', (e) => {
            if (consumedPress) {
                consumedPress = false;
                e.preventDefault();
                e.stopPropagation();
                return;
            }
            e.stopPropagation();
            if (shopInspectMode) {
                showTooltipForTarget(el, guestId, { who: 'shop', source: 'shop' });
            } else if (canAfford) {
                tryPurchaseFromShop(guestId, guest.name, el);
            }
        });

        el.addEventListener('contextmenu', (e) => {
            e.preventDefault();
        });

        // Hold detection for toggling inspect mode
        el.addEventListener('pointerdown', (e) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            if (activePointerId !== null && activePointerId !== e.pointerId) return;
            activePointerId = e.pointerId;
            if (el.setPointerCapture) {
                try {
                    el.setPointerCapture(e.pointerId);
                } catch (_) {
                    // Ignore: capture can fail if pointer is no longer active.
                }
            }
            startPress();
            e.preventDefault();
        });

        el.addEventListener('pointerup', (e) => {
            if (activePointerId !== null && e.pointerId !== activePointerId) return;
            endPress();
        });
        el.addEventListener('pointercancel', (e) => {
            if (activePointerId !== null && e.pointerId !== activePointerId) return;
            endPress();
        });
        el.addEventListener('lostpointercapture', (e) => {
            if (activePointerId !== null && e.pointerId !== activePointerId) return;
            endPress();
        });

        // Fallback for environments with partial pointer-event support.
        el.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            if (window.PointerEvent) return;
            startPress();
            e.preventDefault();
        });
        el.addEventListener('mouseup', () => {
            if (window.PointerEvent) return;
            endPress();
        });
        el.addEventListener('mouseleave', () => {
            if (window.PointerEvent) return;
            endPress();
        });

        el.addEventListener('touchstart', (e) => {
            if (window.PointerEvent) return;
            startPress();
            e.preventDefault();
        }, { passive: false });
        el.addEventListener('touchend', () => {
            if (window.PointerEvent) return;
            endPress();
        });
        el.addEventListener('touchcancel', () => {
            if (window.PointerEvent) return;
            endPress();
        });
    }

    function clearRevealDoorIntel(who = null) {
        if (who) {
            revealDoorIntel[who] = null;
            renderRevealDoorIntel(who);
            return;
        }
        revealDoorIntel.player = null;
        revealDoorIntel.rival = null;
        renderRevealDoorIntel('player');
        renderRevealDoorIntel('rival');
    }

    function setRevealDoorIntel(who, guestIds) {
        const ids = Array.isArray(guestIds) ? guestIds.filter(Boolean) : [];
        if (!ids.length) {
            clearRevealDoorIntel(who);
            return;
        }
        revealDoorIntel[who] = {
            ids: ids.slice(),
            index: 0,
        };
        renderRevealDoorIntel(who);
    }

    function renderRevealDoorIntel(who) {
        if (!gameState) return;
        const doorEl = document.getElementById(who === 'player' ? 'player-door-card' : `${who}-door`);
        if (!doorEl) return;

        const player = who === 'player' ? gameState.player : gameState.rival;
        const intel = revealDoorIntel[who];

        const existing = doorEl.querySelector('.reveal-door-overlay');
        if (existing) existing.remove();

        if (!intel) return;

        // Only show guests that are still in the queue (roundDeck).
        const deck = player.roundDeck || [];
        const queued = intel.ids.filter(id => deck.includes(id));
        if (!queued.length) {
            clearRevealDoorIntel(who);
            return;
        }

        intel.index = intel.index % queued.length;
        const shownIndex = intel.index;
        const guestId = queued[shownIndex];
        const guest = Game.GUESTS[guestId];
        if (!guest) return;

        const overlay = document.createElement('button');
        overlay.type = 'button';
        overlay.className = 'reveal-door-overlay';
        overlay.title = `${guest.name} (${shownIndex + 1}/${queued.length})`;

        const card = createGuestSlot(guestId, false, { interactive: false });
        card.classList.add('reveal-door-card');

        const idx = document.createElement('span');
        idx.className = 'reveal-door-index';
        idx.textContent = `${shownIndex + 1}/${queued.length}`;

        overlay.appendChild(card);
        overlay.appendChild(idx);

        bindRevealDoorOverlayInteractions({ overlay, card, who, guestId, intel, total: queued.length });

        overlay.addEventListener('click', (e) => {
            e.stopPropagation();
            if (overlay.dataset.holdConsumed === 'true') {
                overlay.dataset.holdConsumed = 'false';
                e.preventDefault();
                return;
            }
            if (queued.length <= 1) return;
            intel.index = (intel.index + 1) % queued.length;
            renderRevealDoorIntel(who);
        });

        doorEl.appendChild(overlay);
    }

    function bindRevealDoorOverlayInteractions({ overlay, card, who, guestId, intel, total }) {
        if (!overlay || !card || !guestId || !intel) return;
        const holdMs = 550;
        let holdTimer = null;
        let holdTriggered = false;
        let activePointerId = null;

        const clearHold = ({ clearPointer = true } = {}) => {
            if (holdTimer) {
                clearTimeout(holdTimer);
                holdTimer = null;
            }
            if (clearPointer) activePointerId = null;
        };

        const startHold = () => {
            holdTriggered = false;
            clearHold({ clearPointer: false });
            holdTimer = setTimeout(() => {
                holdTimer = null;
                holdTriggered = true;
                overlay.dataset.holdConsumed = 'true';
                const guest = Game.GUESTS[guestId];
                showTooltipForTarget(card, guestId, { who, source: 'reveal-door' });
                if (guest) {
                    overlay.title = `${guest.name} (${intel.index + 1}/${total})`;
                }
            }, holdMs);
        };

        const endHold = () => clearHold();

        overlay.addEventListener('contextmenu', (e) => e.preventDefault());

        overlay.addEventListener('pointerdown', (e) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            if (activePointerId !== null && activePointerId !== e.pointerId) return;
            activePointerId = e.pointerId;
            startHold();
        });
        overlay.addEventListener('pointerup', (e) => {
            if (activePointerId !== null && e.pointerId !== activePointerId) return;
            endHold();
        });
        overlay.addEventListener('pointercancel', (e) => {
            if (activePointerId !== null && e.pointerId !== activePointerId) return;
            endHold();
        });
        overlay.addEventListener('lostpointercapture', (e) => {
            if (activePointerId !== null && e.pointerId !== activePointerId) return;
            endHold();
        });

        overlay.addEventListener('touchstart', () => {
            if (window.PointerEvent) return;
            startHold();
        }, { passive: true });
        overlay.addEventListener('touchend', () => {
            if (window.PointerEvent) return;
            endHold();
        });
        overlay.addEventListener('touchcancel', () => {
            if (window.PointerEvent) return;
            endHold();
        });

        // Safety net for non-pointer mouse interactions.
        overlay.addEventListener('mousedown', (e) => {
            if (window.PointerEvent || e.button !== 0) return;
            startHold();
        });
        overlay.addEventListener('mouseup', () => {
            if (window.PointerEvent) return;
            endHold();
        });
        overlay.addEventListener('mouseleave', () => {
            if (window.PointerEvent) return;
            endHold();
        });

        overlay.addEventListener('click', () => {
            if (!holdTriggered) return;
            holdTriggered = false;
        });
    }


    function addRoundActionLogEntry(text) {
        if (!text) return;
        roundActionLog.push(text);
        if (roundActionLog.length > 80) roundActionLog.shift();
    }

    function closeActionLogPopup() {
        if (!actionLogPopupEl) return;
        actionLogPopupEl.remove();
        actionLogPopupEl = null;
    }

    function showActionLogPopup(anchorEl) {
        if (!anchorEl || !gameState) return;

        if (actionLogPopupEl) {
            const isSameAnchor = actionLogPopupEl.dataset.anchorId && actionLogPopupEl.dataset.anchorId === anchorEl.id;
            closeActionLogPopup();
            if (isSameAnchor) return;
        }

        const popup = document.createElement('div');
        popup.className = 'action-log-popup';
        popup.dataset.anchorId = anchorEl.id || '';

        const list = document.createElement('div');
        list.className = 'action-log-list';

        if (!roundActionLog.length) {
            const empty = document.createElement('div');
            empty.className = 'action-log-item action-log-empty';
            empty.textContent = 'No actions logged yet this round.';
            list.appendChild(empty);
        } else {
            roundActionLog.slice().reverse().forEach((entry) => {
                const item = document.createElement('div');
                item.className = 'action-log-item';
                item.textContent = entry;
                list.appendChild(item);
            });
        }

        popup.appendChild(list);
        document.body.appendChild(popup);
        actionLogPopupEl = popup;

        const anchorRect = anchorEl.getBoundingClientRect();
        const popupRect = popup.getBoundingClientRect();
        const left = Math.max(10, Math.min(window.innerWidth - popupRect.width - 10, anchorRect.left));
        const top = Math.min(window.innerHeight - popupRect.height - 10, anchorRect.bottom + 8);
        popup.style.left = `${left}px`;
        popup.style.top = `${top}px`;
    }

    // === Center Feedback ===
    function showFeedback(text, type, duration, who = activePartyView) {
        addRoundActionLogEntry(text);
        updateStateDramaBanner(presentationState, text);

        const feedbackEls = [document.getElementById('player-feedback')].filter(Boolean);
        if (!feedbackEls.length) return;

        const popupDuration = Math.max(1700, Math.round((duration || 2200) * 1.2));
        const exitDuration = 1700;

        feedbackEls.forEach((el) => {
            const existing = el.querySelector('.feedback-msg:not(.is-exiting)');
            if (existing) {
                existing.classList.add('is-exiting');
                const existingTicker = existing.querySelector('.feedback-ticker-run, .feedback-ticker-static');
                if (existingTicker) {
                    const currentTransform = window.getComputedStyle(existingTicker).transform;
                    existingTicker.style.animation = 'none';
                    existingTicker.style.transform = currentTransform === 'none' ? 'translateX(0)' : currentTransform;
                    existingTicker.classList.remove('feedback-ticker-run', 'feedback-ticker-static');
                    existingTicker.classList.add('feedback-ticker-exit');
                    // Force layout so the browser uses the frozen transform as the transition start.
                    void existingTicker.offsetWidth;
                    existingTicker.style.transition = `transform ${exitDuration}ms linear`;
                    existingTicker.style.transform = 'translateX(-140%)';
                }
                setTimeout(() => {
                    if (existing.isConnected) existing.remove();
                }, exitDuration);
            }

            const msgEl = document.createElement('div');
            msgEl.className = `feedback-msg ${type || ''}`.trim();
            msgEl.style.setProperty('--feedback-duration', `${popupDuration}ms`);

            const tickerEl = document.createElement('span');
            tickerEl.className = 'feedback-ticker-run';
            tickerEl.textContent = text;
            msgEl.appendChild(tickerEl);
            el.appendChild(msgEl);

            setTimeout(() => {
                if (!msgEl.isConnected || !tickerEl.isConnected || msgEl.classList.contains('is-exiting')) return;
                tickerEl.className = 'feedback-ticker-static';
            }, popupDuration);
        });
    }

    // === Guest Phase Actions ===
    // --- Arrival choice resolution (stackChoice / nameDrop) ---
    // These are shown when an arrival ability reveals guests and needs the
    // player to choose before the next guest is drawn from the deck.

    function enterArrivalStackChoice(who, revealedGuests, venue, opponent, opponentVenue) {
        // Show a choice overlay: player picks which guest should come next
        const player = who === 'player' ? gameState.player : gameState.rival;
        showFeedback('Choose which guest comes next', 'disruption', 3000, who);
        showArrivalChoiceOverlay(who, revealedGuests, (chosenId) => {
            Game.resolveStackChoice(player, chosenId);
            clearRevealDoorIntel(who);
            // Draw already happened — guest is at the door. Just refresh UI.
            renderArrivingGuest(who);
            updateGuestDetail();
            updateHUD();
            checkGuestPhaseDone();
            publishState();
        });
    }

    function enterArrivalNameDropChoice(who, revealedGuests, venue, opponent, opponentVenue) {
        // Show a choice overlay: player picks which guest comes next
        const player = who === 'player' ? gameState.player : gameState.rival;
        showFeedback('Choose which guest comes next', 'disruption', 3000, who);
        showArrivalChoiceOverlay(who, revealedGuests, (chosenId) => {
            Game.resolveNameDropChoice(player, venue, opponent, opponentVenue, chosenId);
            clearRevealDoorIntel(who);
            // Chosen guest moved to top of deck — will be drawn when current guest is admitted
            renderArrivingGuest(who);
            updateGuestDetail();
            updateHUD();
            checkGuestPhaseDone();
            publishState();
        });
    }

    function showArrivalChoiceOverlay(who, guestIds, onChoose) {
        // Remove any existing choice overlay
        const existingOverlay = document.querySelector('.arrival-choice-overlay');
        if (existingOverlay) existingOverlay.remove();

        const doorEl = document.getElementById(who === 'player' ? 'player-door-card' : `${who}-door`);
        if (!doorEl) { onChoose(guestIds[0]); return; }

        const overlay = document.createElement('div');
        overlay.className = 'arrival-choice-overlay';

        guestIds.forEach((guestId) => {
            const guest = Game.GUESTS[guestId];
            if (!guest) return;
            const card = createGuestSlot(guestId, false, { interactive: false });
            card.classList.add('arrival-choice-card');
            card.title = `Pick ${guest.name}`;
            card.addEventListener('click', (e) => {
                e.stopPropagation();
                overlay.remove();
                onChoose(guestId);
            });
            overlay.appendChild(card);
        });

        doorEl.appendChild(overlay);
    }

    // Complete a deferred draw after an arrival stack/nameDrop choice is resolved
    function completeDeferredDraw(who) {
        if (!gameState || gameState.phase !== 'guest') return;
        const player = who === 'player' ? gameState.player : gameState.rival;
        const opponent = who === 'player' ? gameState.rival : gameState.player;
        const venue = Game.VENUES[player.venueId];
        const drawRes = Game.drawNextGuest(player, venue);
        if (drawRes.pendingOut) {
            const exitId = drawRes.pendingOut;
            animateExitGuest(who, typeof exitId === 'string' ? exitId : exitId);
        }

        renderHouseGrid(who);
        renderArrivingGuest(who);

        const arrivingGuestId = player.arrivingGuest;
        const arrivalGuest = arrivingGuestId ? Game.GUESTS[arrivingGuestId] : null;
        const hasArrivalAbility = !!Game.getGuestAbility(arrivalGuest) && Game.getGuestAbility(arrivalGuest).trigger === 'arrival';

        if (hasArrivalAbility) {
            const displayEffects = (drawRes.arrivalResult?.effects || []).filter(e =>
                e !== 'plus one triggered' && !e.startsWith('magnet triggered')
            );
            const popupText = displayEffects.length
                ? `${arrivalGuest.name}: ${displayEffects.join(', ')}`
                : `${arrivalGuest.name}: ${Game.getGuestAbility(arrivalGuest)?.name || 'Ability'} triggered`;
            // Show after the arriving card has rendered in its slot.
            setTimeout(() => showFeedback(popupText, 'disruption', 2500, who), 320);
        }

        // Arrival pings should pop from the arriving card after the draw places it in-slot.
        if (drawRes.arrivalResult?.pings?.length && player.arrivingGuest) {
            setTimeout(() => {
                const pingTarget = getArrivalPingTarget(who, player.arrivingGuest);
                if (pingTarget) spawnAbilityPings(pingTarget, drawRes.arrivalResult.pings);
            }, 320);
        }

        if (drawRes.arrivalResult?.revealedGuests) {
            setRevealDoorIntel(who, drawRes.arrivalResult.revealedGuests);
        }

        updateGuestDetail();
        updateVenueStatus(who);
        updateHUD();
        if (player.busted) {
            document.getElementById(`${who}-area`).classList.add('bust-flash');
            showFeedback(`${player.name} BUSTED!`, 'bust', 3000, who);
            setTimeout(() => {
                document.getElementById(`${who}-area`).classList.remove('bust-flash');
            }, 500);
        }
        checkGuestPhaseDone();
        publishState();
    }

    function createPlayerVisibleSnapshot() {
        if (!gameState?.player) return null;
        return {
            arrivingGuest: gameState.player.arrivingGuest,
            doorClosed: gameState.player.doorClosed,
            busted: gameState.player.busted,
            heat: gameState.player.heat,
            roundMoney: gameState.player.roundMoney,
            roundPoints: gameState.player.roundPoints,
        };
    }

    function hasPlayerVisibleStateChanged(snapshot) {
        if (!snapshot || !gameState?.player) return true;
        const player = gameState.player;
        return snapshot.arrivingGuest !== player.arrivingGuest
            || snapshot.doorClosed !== player.doorClosed
            || snapshot.busted !== player.busted
            || snapshot.heat !== player.heat
            || snapshot.roundMoney !== player.roundMoney
            || snapshot.roundPoints !== player.roundPoints;
    }

    function runAdmit(actor = 'player') {
        if (!gameState || gameState.phase !== 'guest') return;
        if (targetingMode && actor === 'player') exitTargetingMode();
        const { self, opponent, selfKey } = getActorState(actor);
        if (!self.arrivingGuest || self.doorClosed || self.busted) return;

        const venue = Game.VENUES[self.venueId];
        const opponentVenue = Game.VENUES[opponent.venueId];
        const prevPlayerHeat = gameState.player.heat;
        const prevRivalHeat = gameState.rival.heat;
        // Snapshot player's visible state so we can avoid unnecessary re-renders
        const playerSnapshot = createPlayerVisibleSnapshot();
        const result = Game.admitGuest(self, venue, opponent, opponentVenue);
        if (!result) return;
        if (selfKey === 'player') {
            playerFlashWindowInstanceId = typeof self.house[0] === 'object' ? self.house[0].instanceId : null;
        }

        // Animate entry door opening
        animateDoorOpen(selfKey);

        // Show departure/other effects from admission
        if (result.effects && result.effects.length > 0) {
            const guest = Game.GUESTS[result.admitted];
            const admitEffects = result.effects.filter(e =>
                !e.startsWith('departure:') && e !== 'plus one triggered'
            );
            const departureEffects = result.effects.filter(e => e.includes(' departure: '));
            const nonValueAdmitEffects = admitEffects.filter((effect) => !isValueEffectText(effect));
            const nonValueDepartureEffects = departureEffects.filter((effect) => !isValueEffectText(effect));
            if (nonValueAdmitEffects.length && guest) {
                showFeedback(`${guest.name}: ${nonValueAdmitEffects.join(', ')}`, 'disruption', 2500, selfKey);
            }
            if (nonValueDepartureEffects.length) {
                showFeedback(nonValueDepartureEffects.join(', '), 'disruption', 2500, selfKey);
            }
        }

        // Spawn departure pings on slots BEFORE they're removed by renderHouseGrid
        if (result.pings?.length) {
            const slotsEl = document.getElementById(`${selfKey}-slots`);
            if (slotsEl) {
                const departurePings = result.pings.filter(p => p.phase === 'departure');
                spawnGroupedAbilityPings(departurePings, (ping) => {
                    let slot = null;
                    if (ping.instanceId != null) {
                        slot = slotsEl.querySelector(`.occupied-slot[data-instance-id="${ping.instanceId}"]`);
                    }
                    if (!slot) {
                        slot = slotsEl.querySelector(`.occupied-slot[data-guest-id="${ping.guestId}"]`);
                    }
                    return slot;
                });
            }
        }

        if (result.pushedOut && result.pushedOut.length) {
            result.pushedOut.forEach(id => animateExitGuest(selfKey, id));
        }
        if (result.pendingOut) {
            animateExitGuest(selfKey, result.pendingOut);
        }
        renderHouseGrid(selfKey);
        renderArrivingGuest(selfKey);

        const arrivingGuestId = self.arrivingGuest;
        const arrivingGuest = arrivingGuestId ? Game.GUESTS[arrivingGuestId] : null;
        const hasArrivalAbility = !!Game.getGuestAbility(arrivingGuest) && Game.getGuestAbility(arrivingGuest).trigger === 'arrival';
        if (hasArrivalAbility && !hasValuePings(result.arrivalPings)) {
            const displayEffects = (result.arrivalEffects || []).filter(e =>
                e !== 'plus one triggered' && !e.startsWith('magnet triggered')
            );
            const popupText = displayEffects.length
                ? `${arrivingGuest.name}: ${displayEffects.join(', ')}`
                : `${arrivingGuest.name}: ${Game.getGuestAbility(arrivingGuest)?.name || 'Ability'} triggered`;
            // Arrival pop-up should happen after the guest appears in the arriving slot.
            setTimeout(() => showFeedback(popupText, 'disruption', 2500, selfKey), 320);
        }

        // Spawn arrival pings from the arriving guest card in the strip.
        if (result.arrivalPings?.length && self.arrivingGuest) {
            setTimeout(() => {
                const pingTarget = getArrivalPingTarget(selfKey, self.arrivingGuest);
                if (pingTarget) spawnAbilityPings(pingTarget, result.arrivalPings);
            }, 320);
        }
        // Re-render reveal overlay — admitted/drawn guests are no longer in
        // the deck so the ID-based filter will drop them automatically.
        if (revealDoorIntel[selfKey]) renderRevealDoorIntel(selfKey);

        // Handle arrival choices for the NEXT drawn guest (draw already happened,
        // the choice just reorders the deck for subsequent draws)
        if (result.revealedGuests) {
            setRevealDoorIntel(selfKey, result.revealedGuests);
        }

        if (result.deferredDraw && selfKey === 'player') {
            if (result.needsStackChoice && result.revealedGuests?.length >= 2) {
                enterArrivalStackChoice(selfKey, result.revealedGuests, venue, opponent, opponentVenue);
            } else if (result.needsNameDropChoice && result.revealedGuests?.length) {
                enterArrivalNameDropChoice(selfKey, result.revealedGuests, venue, opponent, opponentVenue);
            }
        }

        // Only refresh player detail if the action was by the player, or
        // if the opponent's action changed the player's visible state.
        const playerVisibleStateChanged = hasPlayerVisibleStateChanged(playerSnapshot);
        if (selfKey === 'player' || playerVisibleStateChanged) updateGuestDetail();
        updateVenueStatus(selfKey);
        updateHUD();
        presentationBus.emit(presentationEvents.GUEST_ADMITTED, { who: selfKey, guestId: result.admitted });
        if (Game.GUESTS[result.admitted]?.tier?.toLowerCase?.() === 'rare') {
            presentationBus.emit(presentationEvents.RARE_GUEST_ADMITTED, { who: selfKey, guestId: result.admitted });
            setMomentHint('rare_admit', 1500);
        } else {
            setMomentHint('admit', 1000);
        }
        syncPresentationState({ previousPlayerHeat: prevPlayerHeat, previousRivalHeat: prevRivalHeat });
        removeTooltip();
        removeIconTooltip();

        if (result.busted) {
            presentationBus.emit(presentationEvents.ROUND_BUST, { who: selfKey, source: 'admit' });
            setMomentHint('bust', 1800);
            document.getElementById(`${selfKey}-area`).classList.add('bust-flash');
            showFeedback(`${self.name} BUSTED!`, 'bust', 3000, selfKey);
            setTimeout(() => {
                document.getElementById(`${selfKey}-area`).classList.remove('bust-flash');
            }, 500);
        }

        if (!result.deferredDraw) {
            checkGuestPhaseDone();
        }
        publishState();
    }

    function handleAdmit() {
        dismissInfoPanelPopup();
        if (isMultiplayer() && multiplayerRole === 'join') {
            multiplayerSession?.publish('request-action', { action: 'admit', actor: 'rival' });
            return;
        }
        runAdmit('player');
    }

    function runAbility(actor = 'player', explicitTarget = null) {
        if (!gameState || gameState.phase !== 'guest') return;
        const { self, opponent, selfKey, opponentKey } = getActorState(actor);
        if (self.doorClosed || self.busted) return;

        const selfVenue = Game.VENUES[self.venueId];
        const opponentVenue = Game.VENUES[opponent.venueId];
        const prevPlayerHeat = gameState.player.heat;
        const prevRivalHeat = gameState.rival.heat;
        const selfHouseBefore = getHouseRenderKey(self);
        const opponentHouseBefore = getHouseRenderKey(opponent);
        const selfStructureBefore = getHouseStructureKey(self);
        const opponentStructureBefore = getHouseStructureKey(opponent);
        // Snapshot player's visible state
        const playerSnapshot = createPlayerVisibleSnapshot();
        const selectedForAbility = selfKey === 'player'
            ? (explicitTarget || getSelectedPlayerAbilityTarget())
            : null;
        const result = Game.activateAbility(self, opponent, selfVenue, opponentVenue, selectedForAbility);
        if (!result) return;

        // If the ability needs the player to pick a target, enter targeting mode
        if (result.needsTargetChoice && selfKey === 'player') {
            enterTargetingMode(selectedForAbility, result.validTargets, result.ability.name, result.canTargetArriving);
            return;
        }

        const departureEffects = result.effects.filter(e => e.includes(' departure: '));
        const nonDepartureEffects = result.effects.filter(e => !e.includes(' departure: '));
        const nonValueNonDepartureEffects = nonDepartureEffects.filter((effect) => !isValueEffectText(effect));
        const nonValueDepartureEffects = departureEffects.filter((effect) => !isValueEffectText(effect));

        if (nonValueNonDepartureEffects.length) {
            showFeedback(`${result.ability.name}: ${nonValueNonDepartureEffects.join(', ')}`, 'disruption', 2500, selfKey);
        } else if (!hasValuePings(result.pings)) {
            showFeedback(`${result.ability.name} triggered`, 'disruption', 2500, selfKey);
        }
        if (nonValueDepartureEffects.length) {
            showFeedback(nonValueDepartureEffects.join(', '), 'disruption', 2500, selfKey);
        }
        if (result.revealedGuests) setRevealDoorIntel(selfKey, result.revealedGuests);
        // Abilities may remove guests from either queue; refresh reveal overlays.
        if (!result.revealedGuests && revealDoorIntel[selfKey]) renderRevealDoorIntel(selfKey);
        if (revealDoorIntel[opponentKey]) renderRevealDoorIntel(opponentKey);

        // Spawn ability/departure pings before guests leave their slots.
        if (result.pings?.length) {
            const abilityPings = result.pings.filter(p => p.phase === 'ability');
            spawnGroupedAbilityPings(abilityPings, (ping) => {
                return getAbilityPingTarget(selfKey, ping);
            });

            const departurePings = result.pings.filter(p => p.phase === 'departure');
            spawnGroupedAbilityPings(departurePings, (ping) => {
                const slotsEl = document.getElementById(`${selfKey}-slots`);
                let targetEl = null;
                if (ping.instanceId != null) {
                    targetEl = slotsEl?.querySelector(`.occupied-slot[data-instance-id="${ping.instanceId}"]`);
                }
                if (!targetEl) {
                    targetEl = slotsEl?.querySelector(`.occupied-slot[data-guest-id="${ping.guestId}"]`);
                }
                return targetEl;
            });
        }

        if (result.pushedOut) {
            animateExitGuest(selfKey, result.pushedOut);
        }
        if (result.pendingOut) {
            animateExitGuest(selfKey, result.pendingOut);
        }

        const selfRenderChanged = getHouseRenderKey(self) !== selfHouseBefore;
        const opponentRenderChanged = getHouseRenderKey(opponent) !== opponentHouseBefore;
        const selfStructureChanged = getHouseStructureKey(self) !== selfStructureBefore;
        const opponentStructureChanged = getHouseStructureKey(opponent) !== opponentStructureBefore;
        const shouldSkipSelfRenderForScoreGuest = selfRenderChanged
            && !selfStructureChanged
            && result.ability?.type === 'scoreGuest'
            && result.pings?.some(p => p.phase === 'ability');

        if (selfRenderChanged && !shouldSkipSelfRenderForScoreGuest) {
            renderHouseGrid(selfKey);
        } else if (shouldSkipSelfRenderForScoreGuest) {
            syncAbilitySourceUsedState(selfKey, self, selectedForAbility);
        }

        if (opponentRenderChanged) renderHouseGrid(opponentKey);
        if (!opponentRenderChanged && opponentStructureChanged) renderHouseGrid(opponentKey);
        renderArrivingGuest(selfKey);
        // Only re-render the opponent's arriving area if the player's visible arriving state changed
        const playerVisibleStateChanged = hasPlayerVisibleStateChanged(playerSnapshot);
        if (selfKey === 'player' || playerVisibleStateChanged) renderArrivingGuest(opponentKey);
        if (selfKey === 'player' || playerVisibleStateChanged) updateGuestDetail();
        updateVenueStatus(selfKey);
        updateVenueStatus(opponentKey);
        updateHUD();
        presentationBus.emit(presentationEvents.ABILITY_USED, {
            who: selfKey,
            abilityType: result.ability?.type,
            abilityName: result.ability?.name,
        });
        setMomentHint('ability', 1100);
        syncPresentationState({ previousPlayerHeat: prevPlayerHeat, previousRivalHeat: prevRivalHeat });

        // Keep tooltip open for player ability use — pulse it and disable button
        if (selfKey === 'player' && tooltipEl) {
            tooltipEl.classList.add('tooltip-pulse');
            const abilityBtn = tooltipEl.querySelector('#btn-tooltip-ability');
            if (abilityBtn) {
                abilityBtn.disabled = true;
                abilityBtn.textContent = 'Used';
            }
            // Show the ability description as used
            const abilityDesc = tooltipEl.querySelector('.tt-ability');
            if (abilityDesc) {
                abilityDesc.style.opacity = '0.5';
            }
            setTimeout(() => {
                if (tooltipEl) tooltipEl.classList.remove('tooltip-pulse');
                removeTooltip();
            }, 600);
        } else {
            removeTooltip();
        }
        removeIconTooltip();

        if (opponent.busted) {
            presentationBus.emit(presentationEvents.ROUND_BUST, { who: opponentKey, source: 'ability' });
            setMomentHint('bust', 1800);
            document.getElementById(`${opponentKey}-area`).classList.add('bust-flash');
            showFeedback(`${opponent.name} BUSTED!`, 'bust', 2500, opponentKey);
            setTimeout(() => {
                document.getElementById(`${opponentKey}-area`).classList.remove('bust-flash');
            }, 500);
        }

        checkGuestPhaseDone();
        publishState();
    }

    function handleAbility(explicitTarget = null) {
        if (isMultiplayer() && multiplayerRole === 'join') {
            dismissInfoPanelPopup();
            multiplayerSession?.publish('request-action', { action: 'ability', actor: 'rival' });
            return;
        }
        runAbility('player', explicitTarget);
    }

    async function runCloseDoor(actor = 'player') {
        if (!gameState || gameState.phase !== 'guest') return;
        if (targetingMode && actor === 'player') exitTargetingMode();
        const { self, opponent, selfKey } = getActorState(actor);
        if (self.doorClosed || self.busted) return;
        if (closeDoorPayoutSequenceActive) return;

        const venue = Game.VENUES[self.venueId];
        const playerSnapshot = createPlayerVisibleSnapshot();
        const result = Game.closeDoor(self, venue, opponent);
        if (selfKey === 'player') playerFlashWindowInstanceId = null;
        if (result?.pushedOut && result.pushedOut.length) {
            result.pushedOut.forEach(id => animateExitGuest(selfKey, id));
        }
        if (selfKey === 'player' && result?.processedGuests?.length) {
            suppressNextArrivingRemap = true;
        }
        renderHouseGrid(selfKey);
        renderArrivingGuest(selfKey);
        if (selfKey === 'player' && result?.processedGuests?.length) {
            closeDoorPayoutSequenceActive = true;
            await runCloseDoorPayoutSequence(selfKey, result.processedGuests);
            closeDoorPayoutSequenceActive = false;
        }
        suppressNextArrivingRemap = false;
        const playerVisibleStateChanged = hasPlayerVisibleStateChanged(playerSnapshot);
        if (selfKey === 'player' || playerVisibleStateChanged) updateGuestDetail();
        updateVenueStatus(selfKey);
        updateHUD();
        removeTooltip();
        removeIconTooltip();

        showFeedback('You closed the door safely', 'money', 2000, selfKey);
        setMomentHint('idle', 500);
        checkGuestPhaseDone();
        if (closeDoorPayoutSequencePendingDoneCheck) {
            closeDoorPayoutSequencePendingDoneCheck = false;
            checkGuestPhaseDone();
        }
        publishState();
    }

    function handleCloseDoor() {
        dismissInfoPanelPopup();
        if (isMultiplayer() && multiplayerRole === 'join') {
            multiplayerSession?.publish('request-action', { action: 'close', actor: 'rival' });
            return;
        }
        runCloseDoor('player');
    }

    // === AI Guest Phase ===
    function startAITimer() {
        if (isMultiplayer()) return;
        if (aiTimerId) {
            clearTimeout(aiTimerId);
            aiTimerId = null;
        }
        const baseDelay = 1200;
        const variance = 600;

        function stopAITimer() {
            if (!aiTimerId) return;
            clearTimeout(aiTimerId);
            aiTimerId = null;
        }

        function scheduleNext() {
            aiTimerId = setTimeout(aiTick, baseDelay + Math.random() * variance);
        }

        async function aiTick() {
            if (!gameState || gameState.phase !== 'guest') {
                stopAITimer();
                return;
            }

            const r = gameState.rival;
            if (r.phaseComplete) {
                stopAITimer();
                checkGuestPhaseDone();
                return;
            }

            const action = AI.decideGuestAction(gameState);
            if (!action) {
                // Defensive fallback: if rival still has an active turn, bank safely.
                if (!r.phaseComplete && !r.doorClosed && !r.busted) {
                    await executeAIAction('close');
                    scheduleNext();
                    return;
                }
                stopAITimer();
                checkGuestPhaseDone();
                return;
            }

            await executeAIAction(action);
            if (gameState?.phase === 'guest' && !gameState?.rival?.phaseComplete) {
                scheduleNext();
            } else {
                stopAITimer();
                checkGuestPhaseDone();
            }
        }

        scheduleNext();
    }

    async function executeAIAction(action) {
        const r = gameState.rival;
        const p = gameState.player;
        const rVenue = Game.VENUES[r.venueId];
        const pVenue = Game.VENUES[p.venueId];
        const playerSnapshot = createPlayerVisibleSnapshot();
        const rivalHouseSnapshot = gameState.rival.house.length;
        const prevPlayerHeat = gameState.player.heat;
        const prevRivalHeat = gameState.rival.heat;

        if (action === 'admit') {
            const result = Game.admitGuest(r, rVenue, gameState.player, Game.VENUES[gameState.player.venueId]);
            if (!result) return;

            if (result.effects?.length) {
                const departureEffects = result.effects.filter(e => e.includes(' departure: '));
                if (departureEffects.length) {
                    showFeedback(departureEffects.join(', '), 'disruption', 2500, 'rival');
                }
            }

            // AI auto-resolve deferred arrival choice (draw already happened,
            // just reorder the deck for next draw)
            if (result.deferredDraw) {
                if (result.needsStackChoice && result.revealedGuests?.length >= 2) {
                    // Use AI evaluation that accounts for heat, abilities, and synergies
                    const aVal = AI.evaluateGuestForChoice(result.revealedGuests[0], r, rVenue, p, pVenue);
                    const bVal = AI.evaluateGuestForChoice(result.revealedGuests[1], r, rVenue, p, pVenue);
                    const firstId = aVal >= bVal ? result.revealedGuests[0] : result.revealedGuests[1];
                    Game.resolveStackChoice(r, firstId);
                } else if (result.needsNameDropChoice && result.revealedGuests?.length) {
                    let bestId = result.revealedGuests[0];
                    let bestVal = -Infinity;
                    for (const id of result.revealedGuests) {
                        const val = AI.evaluateGuestForChoice(id, r, rVenue, p, pVenue);
                        if (val > bestVal) { bestVal = val; bestId = id; }
                    }
                    Game.resolveNameDropChoice(r, rVenue, p, pVenue, bestId);
                }
            }

            // Spawn departure pings before slots are removed
            if (result.pings?.length) {
                const slotsEl = document.getElementById('rival-slots');
                if (slotsEl) {
                    const departurePings = result.pings.filter(p => p.phase === 'departure');
                    spawnGroupedAbilityPings(departurePings, (ping) => {
                        if (ping.instanceId != null) {
                            const byInstance = slotsEl.querySelector(`.occupied-slot[data-instance-id="${ping.instanceId}"]`);
                            if (byInstance) return byInstance;
                        }
                        return slotsEl.querySelector(`.occupied-slot[data-guest-id="${ping.guestId}"]`);
                    });
                }
            }

            if (result.pushedOut && result.pushedOut.length) {
                result.pushedOut.forEach(id => animateExitGuest('rival', id));
            }
            if (result.pendingOut) {
                animateExitGuest('rival', result.pendingOut);
            }
            // Only re-render rival grid if their house visibly changed
            if (gameState.rival.house.length !== rivalHouseSnapshot) {
                renderHouseGrid('rival');
            }
            // Re-render reveal overlay — drawn guest no longer in deck.
            if (revealDoorIntel.rival) renderRevealDoorIntel('rival');

            // Spawn arrival pings for the next drawn guest from its card.
            if (result.arrivalPings?.length && r.arrivingGuest) {
                setTimeout(() => {
                    const pingTarget = getArrivalPingTarget('rival', r.arrivingGuest);
                    if (pingTarget) spawnAbilityPings(pingTarget, result.arrivalPings);
                }, 320);
            }

            const rivalArrivalGuest = r.arrivingGuest ? Game.GUESTS[r.arrivingGuest] : null;
            if (Game.getGuestAbility(rivalArrivalGuest)?.trigger === 'arrival') {
                const displayEffects = (result.arrivalEffects || []).filter(e =>
                    e !== 'plus one triggered' && !e.startsWith('magnet triggered')
                );
                const popupText = displayEffects.length
                    ? `${rivalArrivalGuest.name}: ${displayEffects.join(', ')}`
                    : `${rivalArrivalGuest.name}: ${Game.getGuestAbility(rivalArrivalGuest)?.name || 'Ability'} triggered`;
                setTimeout(() => showFeedback(popupText, 'disruption', 2500, 'rival'), 320);
            }

            presentationBus.emit(presentationEvents.GUEST_ADMITTED, { who: 'rival', guestId: result.admitted });
            if (Game.GUESTS[result.admitted]?.tier?.toLowerCase?.() === 'rare') {
                presentationBus.emit(presentationEvents.RARE_GUEST_ADMITTED, { who: 'rival', guestId: result.admitted });
                setMomentHint('rare_admit', 1500);
            } else {
                setMomentHint('admit', 900);
            }

            if (result.busted) {
                presentationBus.emit(presentationEvents.ROUND_BUST, { who: 'rival', source: 'admit' });
                setMomentHint('bust', 1800);
                document.getElementById('rival-area').classList.add('bust-flash');
                showFeedback(`${r.name} BUSTED!`, 'bust', 2500, 'rival');
                setTimeout(() => {
                    document.getElementById('rival-area').classList.remove('bust-flash');
                }, 500);
            }
        } else if (action === 'ability' || (typeof action === 'object' && action.action === 'houseAbility')) {
            let selectedGuest = null;
            if (typeof action === 'object' && action.action === 'houseAbility') {
                // House ability with targeting: build the selectedGuest param
                const entry = r.house.find(e => typeof e !== 'string' && e.instanceId === action.instanceId);
                if (!entry) return;
                selectedGuest = {
                    source: 'house',
                    guestId: entry.guestId,
                    instanceId: action.instanceId,
                    targetInstanceId: action.targetInstanceId,
                };
            }
            let result = Game.activateAbility(r, p, rVenue, pVenue, selectedGuest);
            if (!result) return;

            // AI auto-resolve: if the ability needs a target choice, pick one automatically
            if (result.needsTargetChoice && result.validTargets?.length) {
                const abilityType = result.ability?.type;
                let picked = null;
                if (abilityType === 'scoreGuest') {
                    // Pick highest-value guest
                    let bestVal = -Infinity;
                    for (const t of result.validTargets) {
                        const g = Game.GUESTS[t.guestId];
                        if (g && (g.money + g.points) > bestVal) {
                            bestVal = g.money + g.points;
                            picked = t;
                        }
                    }
                } else if (abilityType === 'refreshAction') {
                    // Pick a guest whose ability has been used
                    for (const t of result.validTargets) {
                        const entry = r.house[t.index];
                        if (entry && typeof entry !== 'string' && entry.abilityUsed) {
                            picked = t;
                            break;
                        }
                    }
                } else {
                    // boot/bounce: pick lowest-value non-locked guest
                    let bestVal = Infinity;
                    for (const t of result.validTargets) {
                        const entry = r.house[t.index];
                        if (entry && typeof entry !== 'string' && entry.lockUntilClose) continue;
                        const g = Game.GUESTS[t.guestId];
                        if (g && (g.money + g.points) < bestVal) {
                            bestVal = g.money + g.points;
                            picked = t;
                        }
                    }
                }
                if (picked) {
                    const targetEntry = r.house[picked.index];
                    const retryTarget = {
                        ...(selectedGuest || { source: 'arriving', guestId: r.arrivingGuest }),
                        targetInstanceId: targetEntry?.instanceId ?? null,
                    };
                    result = Game.activateAbility(r, p, rVenue, pVenue, retryTarget);
                    if (!result) return;
                } else {
                    // No valid target found; mark the ability as used so we don't loop
                    if (selectedGuest?.source === 'house') {
                        const entry = r.house.find(e => typeof e !== 'string' && e.instanceId === selectedGuest.instanceId);
                        if (entry) entry.abilityUsed = true;
                    } else {
                        r.arrivingAbilityUsed = true;
                    }
                    return;
                }
            }

            // AI auto-resolve: if the ability needs a stack choice, use smart evaluation
            if (result.needsStackChoice && result.revealedGuests?.length >= 2) {
                const aVal = AI.evaluateGuestForChoice(result.revealedGuests[0], r, rVenue, p, pVenue);
                const bVal = AI.evaluateGuestForChoice(result.revealedGuests[1], r, rVenue, p, pVenue);
                const firstId = aVal >= bVal ? result.revealedGuests[0] : result.revealedGuests[1];
                Game.resolveStackChoice(r, firstId);
            }

            // AI auto-resolve: opponentStackChoice puts the WORST guest on top for the player
            if (result.needsOpponentStackChoice && result.revealedGuests?.length >= 2) {
                // Evaluate from player's perspective - pick the worse guest for them
                const aVal = AI.evaluateGuestForChoice(result.revealedGuests[0], p, pVenue, r, rVenue);
                const bVal = AI.evaluateGuestForChoice(result.revealedGuests[1], p, pVenue, r, rVenue);
                // Put the worse guest on top (will be drawn next by player)
                const worstId = aVal <= bVal ? result.revealedGuests[0] : result.revealedGuests[1];
                Game.resolveOpponentStackChoice(p, worstId);
            }

            // AI auto-resolve: if the ability needs a name-drop choice, use smart evaluation
            if (result.needsNameDropChoice && result.revealedGuests?.length) {
                let bestId = result.revealedGuests[0];
                let bestVal = -Infinity;
                for (const id of result.revealedGuests) {
                    const val = AI.evaluateGuestForChoice(id, r, rVenue, p, pVenue);
                    if (val > bestVal) { bestVal = val; bestId = id; }
                }
                Game.resolveNameDropChoice(r, rVenue, p, pVenue, bestId);
            }

            showFeedback(`${r.name}: \u26A1 ${result.ability.name}`, 'disruption', 2500, 'rival');
            presentationBus.emit(presentationEvents.ABILITY_USED, {
                who: 'rival',
                abilityType: result.ability?.type,
                abilityName: result.ability?.name,
            });
            setMomentHint('ability', 1000);
            if (result.revealedGuests) setRevealDoorIntel('rival', result.revealedGuests);
            // Refresh reveal overlays in case ability removed guests from queues.
            if (!result.revealedGuests && revealDoorIntel.rival) renderRevealDoorIntel('rival');
            if (revealDoorIntel.player) renderRevealDoorIntel('player');
            if (result.pushedOut) {
                animateExitGuest('rival', result.pushedOut);
            }
            if (result.pendingOut) {
                animateExitGuest('rival', result.pendingOut);
            }

            // Check if player was busted
            if (p.busted) {
                presentationBus.emit(presentationEvents.ROUND_BUST, { who: 'player', source: 'rival-ability' });
                setMomentHint('bust', 1800);
                document.getElementById('player-area').classList.add('bust-flash');
                showFeedback(`${p.name} BUSTED!`, 'bust', 3000, 'player');
                updateGuestDetail();
                updateVenueStatus('player');
                setTimeout(() => {
                    document.getElementById('player-area').classList.remove('bust-flash');
                }, 500);
            }

            // Only re-render player grid if their visible state actually changed
            if (hasPlayerVisibleStateChanged(playerSnapshot)) renderHouseGrid('player');
            // Only re-render rival grid if their house visibly changed
            if (gameState.rival.house.length !== rivalHouseSnapshot) {
                renderHouseGrid('rival');
            }
        } else if (action === 'close') {
            const result = Game.closeDoor(r, rVenue, gameState.player);
            if (result?.pushedOut) {
                animateExitGuest('rival', result.pushedOut);
            }
            // Only re-render if house changed
            if (gameState.rival.house.length !== rivalHouseSnapshot) {
                renderHouseGrid('rival');
            }
            if (result?.processedGuests?.length) {
                closeDoorPayoutSequenceActive = true;
                await runCloseDoorPayoutSequence('rival', result.processedGuests);
                closeDoorPayoutSequenceActive = false;
            }
            showFeedback(`${r.name} closed their door`, 'money', 2000, 'rival');
        }

        renderArrivingGuest('rival');
        // Only update player's arriving area if their visible arriving state changed
        const playerVisibleStateChanged = hasPlayerVisibleStateChanged(playerSnapshot);
        if (playerVisibleStateChanged) renderArrivingGuest('player');
        updateVenueStatus('rival');
        // Refresh player UI only if their visible state changed
        updateVenueStatus('player');
        if (playerVisibleStateChanged) updateGuestDetail();
        updateHUD();
        if (gameState.player.heat > prevPlayerHeat) {
            presentationBus.emit(presentationEvents.RIVAL_SPIKE, {
                amount: gameState.player.heat - prevPlayerHeat,
                previousHeat: prevPlayerHeat,
                currentHeat: gameState.player.heat,
            });
        }
        syncPresentationState({ previousPlayerHeat: prevPlayerHeat, previousRivalHeat: prevRivalHeat });
    }

    // === Phase Transitions ===
    function checkGuestPhaseDone() {
        if (!gameState || gameState.phase !== 'guest') return;
        if (closeDoorPayoutSequenceActive) {
            closeDoorPayoutSequencePendingDoneCheck = true;
            return;
        }
        if (!Game.bothDone(gameState)) return;

        // Both players done - stop AI timer
        if (aiTimerId) { clearTimeout(aiTimerId); aiTimerId = null; }

        runRoundResultsTransition();
        publishState();
    }

    function showRoundResults() {
        const p = gameState.player;
        const r = gameState.rival;

        // Capture round earnings before endGuestPhase resets them.
        const pEarned = Game.getRoundEarnings(p);
        const rEarned = Game.getRoundEarnings(r);

        Game.endGuestPhase(gameState);
        updateHUD();
        presentationBus.emit(presentationEvents.ROUND_BANKED, {
            player: { money: pEarned.money, points: pEarned.points, busted: pEarned.busted },
            rival: { money: rEarned.money, points: rEarned.points, busted: rEarned.busted },
            round: gameState.round,
        });

        const targetReached = !!gameState.winner;

        const playerHtml = `<h3>Round ${gameState.round} Results</h3>
            <div class="results-row"><span class="label player-color">${p.name}</span></div>
            <div class="results-row"><span class="label">💵 Money earned</span><span class="value ${pEarned.busted ? 'bust-value' : 'positive'}">+$${pEarned.money}${pEarned.busted ? ' (busted)' : ''}</span></div>
            <div class="results-row"><span class="label">⭐ Points earned</span><span class="value ${pEarned.busted ? 'bust-value' : 'positive'}">+${pEarned.points}${pEarned.busted ? ' (busted)' : ''}</span></div>`;

        const rivalHtml = `<h3>Round ${gameState.round} Results</h3>
            <div class="results-row"><span class="label rival-color">${r.name}</span></div>
            <div class="results-row"><span class="label">💵 Money earned</span><span class="value ${rEarned.busted ? 'bust-value' : 'positive'}">+$${rEarned.money}${rEarned.busted ? ' (busted)' : ''}</span></div>
            <div class="results-row"><span class="label">⭐ Points earned</span><span class="value ${rEarned.busted ? 'bust-value' : 'positive'}">+${rEarned.points}${rEarned.busted ? ' (busted)' : ''}</span></div>`;

        document.getElementById('player-results-content').innerHTML = playerHtml;
        const rivalResultsContent = document.getElementById('rival-results-content');
        if (rivalResultsContent) rivalResultsContent.innerHTML = rivalHtml;
        document.getElementById('btn-next-phase').textContent = targetReached ? 'Final Results' : 'Continue to Shop';

        // Show results panel
        document.getElementById('guest-phase-panel').style.display = 'none';
        setResultsPanelsVisible(true);
        document.getElementById('buy-phase-panel').style.display = 'none';
        document.getElementById('gameover-panel').style.display = 'none';

        if (!targetReached) {
            // Enter buy phase immediately when results appear, but keep results visible
            // until player confirms and opens the shop panel.
            startBuyPhase({ deferPanel: true });
            setPhoneBuyPhaseLayout(true);
        }

        publishState();
    }

    // Render round results content without mutating game state (used by join player via state-sync).
    function renderRoundResultsContent() {
        const p = gameState.player;
        const r = gameState.rival;
        const pEarned = Game.getRoundEarnings(p);
        const rEarned = Game.getRoundEarnings(r);
        const targetReached = !!gameState.winner;

        const playerHtml = `<h3>Round ${gameState.round} Results</h3>
            <div class="results-row"><span class="label player-color">${p.name}</span></div>
            <div class="results-row"><span class="label">💵 Money earned</span><span class="value ${pEarned.busted ? 'bust-value' : 'positive'}">+$${pEarned.money}${pEarned.busted ? ' (busted)' : ''}</span></div>
            <div class="results-row"><span class="label">⭐ Points earned</span><span class="value ${pEarned.busted ? 'bust-value' : 'positive'}">+${pEarned.points}${pEarned.busted ? ' (busted)' : ''}</span></div>`;

        const rivalHtml = `<h3>Round ${gameState.round} Results</h3>
            <div class="results-row"><span class="label rival-color">${r.name}</span></div>
            <div class="results-row"><span class="label">💵 Money earned</span><span class="value ${rEarned.busted ? 'bust-value' : 'positive'}">+$${rEarned.money}${rEarned.busted ? ' (busted)' : ''}</span></div>
            <div class="results-row"><span class="label">⭐ Points earned</span><span class="value ${rEarned.busted ? 'bust-value' : 'positive'}">+${rEarned.points}${rEarned.busted ? ' (busted)' : ''}</span></div>`;

        document.getElementById('player-results-content').innerHTML = playerHtml;
        const rivalResultsContent = document.getElementById('rival-results-content');
        if (rivalResultsContent) rivalResultsContent.innerHTML = rivalHtml;
        document.getElementById('btn-next-phase').textContent = targetReached ? 'Final Results' : 'Continue to Shop';
    }

    function handleNextPhase() {
        dismissInfoPanelPopup();
        const targetReached = !!gameState.winner;

        if (targetReached) {
            Game.endBuyPhase(gameState);
            showGameOver();
        } else {
            showBuyPanel();
        }
    }

    // === Buy Phase ===
    function startBuyPhase(options = {}) {
        const deferPanel = !!options.deferPanel;
        gameState.phase = 'buy';
        updateHUD();
        setMomentHint('shop', 1400);
        syncVenueActors('player');
        syncVenueActors('rival');

        // Generate markets
        const playerMarket = Game.getMarket(gameState.player.venueId);
        const rivalMarket = Game.getMarket(gameState.rival.venueId);

        if (!isMultiplayer()) {
            const aiBuys = AI.decideBuyPhaseActions(gameState, rivalMarket);
            aiBuys.forEach(guestId => Game.buyGuest(gameState.rival, guestId));

            if (aiBuys.length > 0) {
                const names = aiBuys.map(id => Game.GUESTS[id].name).join(', ');
                showFeedback(`${gameState.rival.name} bought: ${names}`, 'disruption', 3000, 'rival');
            }
        }

        currentMarket = isMultiplayer()
            ? { player: playerMarket, rival: rivalMarket }
            : playerMarket;
        renderShop();

        if (!deferPanel) {
            showBuyPanel();
        }
    }

    function showBuyPanel() {
        document.getElementById('guest-phase-panel').style.display = 'none';
        setResultsPanelsVisible(false);
        document.getElementById('buy-phase-panel').style.display = '';
        document.getElementById('gameover-panel').style.display = 'none';
        updateShopInspectToggle();
        setPhoneBuyPhaseLayout(true);
    }

    function renderShopCard(guestId, cost, canAfford, container) {
        const guest = Game.GUESTS[guestId];
        const upgradeCardText = {
            slotIncrease: '+1 slot',
            heatCapIncrease: '+1 🔥',
        };

        const wrapper = document.createElement('div');
        wrapper.className = 'deck-manage-card shop-card-wrapper' + (canAfford ? '' : ' disabled');

        const costLabel = document.createElement('div');
        costLabel.className = 'shop-card-cost';
        costLabel.textContent = '$' + cost;
        wrapper.appendChild(costLabel);

        const slot = createGuestSlot(guestId, false, { interactive: false });
        slot.removeAttribute('title');

        if (guest.isShopItem) {
            const upgradeText = document.createElement('div');
            upgradeText.className = 'shop-upgrade-card-text';
            upgradeText.textContent = upgradeCardText[guestId] || guest.name;
            slot.appendChild(upgradeText);
        }

        wrapper.appendChild(slot);

        bindShopCardInteractions(wrapper, guestId, canAfford);

        container.appendChild(wrapper);
    }

    function renderShop() {
        const shopMoney = document.getElementById('shop-money');
        const shopPlayer = gameState.player;
        shopMoney.textContent = `\u{1F4B5} $${shopPlayer.money}`;

        const grid = document.getElementById('shop-grid');
        grid.innerHTML = '';
        const upgradesPanel = document.getElementById('shop-upgrades');
        upgradesPanel.innerHTML = '';

        const readOnlyShop = false;

        // Sort guest cards by cost (cheapest first)
        const market = getLocalMarket().slice();
        market.sort((a, b) => Game.GUESTS[a].cost - Game.GUESTS[b].cost);

        // Render guest cards in the main grid
        market.forEach(guestId => {
            const guest = Game.GUESTS[guestId];
            const cost = guest.cost;
            const canAfford = !readOnlyShop && shopPlayer.money >= cost;
            renderShopCard(guestId, cost, canAfford, grid);
        });

        // Render upgrade items in the sidebar
        const upgradeLabel = document.createElement('div');
        upgradeLabel.className = 'shop-upgrades-label';
        upgradeLabel.textContent = 'UPGRADES';

        ['slotIncrease', 'heatCapIncrease'].forEach(guestId => {
            const guest = Game.GUESTS[guestId];
            let cost = guest.cost;
            if (guestId === 'slotIncrease') {
                cost = 3 + (shopPlayer.shopItemPurchases.slotIncrease * 2);
            } else if (guestId === 'heatCapIncrease') {
                cost = 4 + (shopPlayer.shopItemPurchases.heatCapIncrease * 3);
            }
            const canAfford = !readOnlyShop && shopPlayer.money >= cost;
            renderShopCard(guestId, cost, canAfford, upgradesPanel);
        });
        upgradesPanel.appendChild(upgradeLabel);
    }

    function runDoneShopping(actor = 'player') {
        if (actor === 'rival' && isMultiplayer()) {
            gameState.rival.phaseComplete = true;
            publishState();
            return;
        }

        Game.endBuyPhase(gameState);
        setPhoneBuyPhaseLayout(false);

        if (gameState.phase === 'gameover') {
            showGameOver();
        } else {
            startNewRound();
        }
        publishState();
    }

    function runBuyGuest(actor, guestId) {
        if (!gameState || gameState.phase !== 'buy' || !guestId) return;
        const { self } = getActorState(actor);
        if (Game.buyGuest(self, guestId)) {
            updateHUD();
            publishState();
        }
    }

    function handleDoneShopping() {
        deactivateShopInspectMode();
        dismissInfoPanelPopup();
        if (isMultiplayer() && multiplayerRole === 'join') {
            multiplayerSession?.publish('request-action', { action: 'done-shopping', actor: 'rival' });
            showFeedback('Waiting for host to continue…', 'points', 1500, 'player');
            return;
        }

        runDoneShopping('player');
    }

    // === Game Flow ===
    function startGame(name, venueType, pointTarget, options = {}) {
        Renderer.resetAnimState();

        // Pick rival
        const venueKeys = Object.keys(Game.VENUES).filter(k => k !== venueType);
        const rivalVenue = options.rivalVenue || venueKeys[Math.floor(Math.random() * venueKeys.length)];
        const rivalName = options.rivalName || RIVAL_NAMES[Math.floor(Math.random() * RIVAL_NAMES.length)];

        gameState = Game.createGameState(name, venueType, rivalName, rivalVenue, pointTarget);
        clearVenueActors();

        // Override player deck with the loadout deck
        if (loadoutState) {
            gameState.player.fullDeck = [...loadoutState.deck];
            gameState.player.guestList = [...loadoutState.guestList];

            // In solo mode, mirror the player's deck for the rival unless a specific rival deck is supplied.
            if (!isMultiplayer() && !options.rivalDeck?.length) {
                gameState.rival.fullDeck = [...loadoutState.deck];
            }
        }
        if (options.rivalDeck?.length) gameState.rival.fullDeck = [...options.rivalDeck];
        if (options.rivalGuestList?.length) gameState.rival.guestList = [...options.rivalGuestList];

        const predictedPhases = ['preMatch', 'liveMatch'];
        const preMatchPlan = performanceRuntime?.planStreaming(predictedPhases) || [];
        const prioritized = preMatchPlan
            .filter((item) => item.assetId.startsWith('sprite:') && item.decompressEarly)
            .slice(0, 10)
            .map((item) => item.assetId.replace('sprite:', ''));
        scheduleSpriteWarmup(prioritized);

        switchScreen('game');
        updatePlayAreaLabels();
        syncPresentationState();
        startNewRound();
    }

    function startNewRound() {
        deactivateShopInspectMode();
        const arrivalInfo = Game.startGuestPhase(gameState);
        roundActionLog = [];
        closeActionLogPopup();
        clearRevealDoorIntel();
        playerFlashWindowInstanceId = null;
        setPhoneBuyPhaseLayout(false);

        showFeedback(`ROUND ${gameState.round}`, 'points', 1500, 'player');
        setMomentHint('idle', 600);

        // Reset UI
        document.getElementById('guest-phase-panel').style.display = '';
        setResultsPanelsVisible(false);
        document.getElementById('buy-phase-panel').style.display = 'none';
        document.getElementById('gameover-panel').style.display = 'none';

        renderHouseGrid('player');
        renderHouseGrid('rival');
        renderArrivingGuest('player');
        renderArrivingGuest('rival');
        updateGuestDetail();
        updateVenueStatus('player');
        updateVenueStatus('rival');
        updatePlayAreaLabels();
        updateHUD();
        setPartyView('player', false);

        // Handle arrival effects from the initial draw
        if (arrivalInfo?.playerArrival) {
            const pa = arrivalInfo.playerArrival;
            if (pa.effects?.length) {
                const guest = Game.GUESTS[gameState.player.arrivingGuest];
                if (guest) showFeedback(`${guest.name}: ${pa.effects.join(', ')}`, 'disruption', 2500, 'player');
            }
            if (pa.pings?.length && gameState.player.arrivingGuest) {
                setTimeout(() => {
                    const pingTarget = getArrivalPingTarget('player', gameState.player.arrivingGuest);
                    if (pingTarget) spawnAbilityPings(pingTarget, pa.pings);
                }, 320);
            }
            if (pa.revealedGuests) setRevealDoorIntel('player', pa.revealedGuests);
            if (pa.needsStackChoice && pa.revealedGuests?.length >= 2) {
                const venue = Game.VENUES[gameState.player.venueId];
                enterArrivalStackChoice('player', pa.revealedGuests, venue, gameState.rival, Game.VENUES[gameState.rival.venueId]);
            } else if (pa.needsNameDropChoice && pa.revealedGuests?.length) {
                const venue = Game.VENUES[gameState.player.venueId];
                enterArrivalNameDropChoice('player', pa.revealedGuests, venue, gameState.rival, Game.VENUES[gameState.rival.venueId]);
            }
        }
        // AI auto-resolves its own arrival choices
        if (arrivalInfo?.rivalArrival) {
            const ra = arrivalInfo.rivalArrival;
            if (ra.needsStackChoice && ra.revealedGuests?.length >= 2) {
                autoResolveArrivalChoice(gameState.rival, ra);
            } else if (ra.needsNameDropChoice && ra.revealedGuests?.length) {
                autoResolveArrivalChoice(gameState.rival, ra);
            }
        }

        // Start AI
        setTimeout(() => startAITimer(), 800);
        publishState();
    }

    function autoResolveArrivalChoice(player, arrivalResult) {
        if (arrivalResult.needsStackChoice && arrivalResult.revealedGuests?.length >= 2) {
            const a = Game.GUESTS[arrivalResult.revealedGuests[0]];
            const b = Game.GUESTS[arrivalResult.revealedGuests[1]];
            const aVal = (a?.money || 0) + (a?.points || 0);
            const bVal = (b?.money || 0) + (b?.points || 0);
            const firstId = aVal >= bVal ? arrivalResult.revealedGuests[0] : arrivalResult.revealedGuests[1];
            Game.resolveStackChoice(player, firstId);
        } else if (arrivalResult.needsNameDropChoice && arrivalResult.revealedGuests?.length) {
            let bestId = arrivalResult.revealedGuests[0];
            let bestVal = -Infinity;
            for (const id of arrivalResult.revealedGuests) {
                const g = Game.GUESTS[id];
                const val = (g?.money || 0) + (g?.points || 0);
                if (val > bestVal) { bestVal = val; bestId = id; }
            }
            Game.resolveNameDropChoice(player, Game.VENUES[player.venueId], null, null, bestId);
        }
    }

    // === Game Over ===
    function showGameOver() {
        const won = gameState.winner === 'player';
        const p = gameState.player;
        const r = gameState.rival;

        document.getElementById('hud-phase').textContent = 'GAME OVER';
        setMomentHint(gameState.winner === 'player' ? 'win' : 'loss', 2200);

        const title = document.getElementById('gameover-title');
        title.textContent = won ? 'Victory!' : 'Defeated!';
        title.className = won ? 'win' : 'lose';

        document.getElementById('gameover-message').textContent = won
            ? `${p.name} dominated the scene! Congratulations!`
            : `${r.name} outscored you. Better luck next time!`;

        document.getElementById('gameover-stats').innerHTML = `
            <div class="gameover-stat-card">
                <div class="stat-label">Your Points</div>
                <div class="stat-value player-color">${p.points}</div>
            </div>
            <div class="gameover-stat-card">
                <div class="stat-label">Rival Points</div>
                <div class="stat-value rival-color">${r.points}</div>
            </div>
            <div class="gameover-stat-card">
                <div class="stat-label">Your Deck</div>
                <div class="stat-value">${p.fullDeck.length} guests</div>
            </div>
            <div class="gameover-stat-card">
                <div class="stat-label">Rival Deck</div>
                <div class="stat-value">${r.fullDeck.length} guests</div>
            </div>
        `;

        // Show game over panel
        document.getElementById('guest-phase-panel').style.display = 'none';
        setResultsPanelsVisible(false);
        document.getElementById('buy-phase-panel').style.display = 'none';
        document.getElementById('gameover-panel').style.display = '';

        startGameOverAnim(won);
    }

    // === Loadout Management ===
    function getGuestListsForVenue(venueId) {
        return Object.entries(Game.GUEST_LISTS).filter(([, list]) => list.venueId === venueId);
    }

    function getAllDecks() {
        return Object.entries(Game.DECKS);
    }

    function getDefaultDeckId() {
        const decks = getAllDecks();
        return decks.length ? decks[0][0] : null;
    }

    function createNeutralInventoryCounts() {
        return Object.keys(Game.GUESTS)
            .filter((guestId) => Game.GUESTS[guestId]?.venue === 'Neutral')
            .sort((a, b) => Game.GUESTS[a].name.localeCompare(Game.GUESTS[b].name))
            .reduce((acc, guestId) => {
                acc[guestId] = 2;
                return acc;
            }, {});
    }

    function resetDeckManageInspectState() {
        loadoutState.deckInspectMode = false;
    }

    function applyDeck(deckId) {
        const deck = Game.DECKS[deckId];
        if (!deck) return;
        loadoutState.selectedDeckId = deckId;
        loadoutState.previewDeckId = deckId;
        loadoutState.deck = [...deck.guests].slice(0, DECK_INSPECT_MAX_SIZE);
        resetDeckManageInspectState();
    }

    function getDefaultGuestListId(venueId) {
        const lists = getGuestListsForVenue(venueId);
        return lists.length ? lists[0][0] : null;
    }

    function applyGuestList(listId) {
        const list = Game.GUEST_LISTS[listId];
        if (!list) return;
        loadoutState.selectedGuestListId = listId;
        loadoutState.previewGuestListId = listId;
        loadoutState.guestList = [...list.guests];
    }

    function initLoadout() {
        const defaultVenue = 'velvetRoom';
        const defaultDeckId = getDefaultDeckId();
        const defaultGuestListId = getDefaultGuestListId(defaultVenue);
        loadoutState = {
            venueId: defaultVenue,
            deck: defaultDeckId
                ? [...Game.DECKS[defaultDeckId].guests].slice(0, DECK_INSPECT_MAX_SIZE)
                : [...Game.VENUES[defaultVenue].startingDeck].slice(0, DECK_INSPECT_MAX_SIZE),
            inventory: [...Game.VENUES[defaultVenue].market],
            selectedDeckId: defaultDeckId,
            previewDeckId: defaultDeckId,
            selectedGuestListId: defaultGuestListId,
            previewGuestListId: defaultGuestListId,
            guestList: defaultGuestListId ? [...Game.GUEST_LISTS[defaultGuestListId].guests] : [...Game.VENUES[defaultVenue].startingDeck],
            deckInspectMode: false,
            deckInventoryCounts: createNeutralInventoryCounts(),
        };
        selectedVenueType = defaultVenue;
        renderLoadout();
    }

    function renderLoadout() {
        renderLoadoutVenue();
        renderLoadoutDeck();
        renderLoadoutGuestList();
        checkStartEnabled();
    }

    function renderLoadoutVenue() {
        const venue = Game.VENUES[loadoutState.venueId];
        const venueNameEl = document.getElementById('loadout-venue-name');
        if (venueNameEl) venueNameEl.textContent = venue.name;
        const body = document.getElementById('loadout-venue-body');
        body.innerHTML = `
            <div class="arcade-venue-stats-row">
            </div>
        `;
    }

    function renderLoadoutDeck() {
        const body = document.getElementById('loadout-deck-body');
        const count = loadoutState.deck.length;
        const valid = count >= MIN_DECK_SIZE;

        const countEl = document.getElementById('arcade-deck-count');
        if (countEl) countEl.textContent = `${count} Cards`;

        body.innerHTML = '';
        if (!valid) {
            body.innerHTML = `<div class="loadout-deck-warning" style="font-family:'Press Start 2P',monospace;font-size:0.35rem;color:var(--color-heat);padding:4px;">Need at least ${MIN_DECK_SIZE} cards</div>`;
        }
        renderLoadoutGuestCards_horizontal(body, loadoutState.deck, { interactive: true });
    }

    function renderLoadoutGuestList() {
        const body = document.getElementById('loadout-guest-list-body');
        const count = loadoutState.guestList.length;
        const valid = count >= MIN_DECK_SIZE;

        const countEl = document.getElementById('arcade-roster-count');
        if (countEl) countEl.textContent = `${count} Cards`;

        body.innerHTML = '';
        if (!valid) {
            body.innerHTML = `<div class="loadout-deck-warning" style="font-family:'Press Start 2P',monospace;font-size:0.35rem;color:var(--color-heat);padding:4px;">Need at least ${MIN_DECK_SIZE} cards</div>`;
        }
        renderLoadoutGuestCards_horizontal(body, loadoutState.guestList, { interactive: true });
    }

    function renderLoadoutGuestCards(containerId, guests) {
        const container = document.getElementById(containerId);
        if (!container) return;

        container.innerHTML = '';
        guests.forEach((guestId) => {
            const slot = createGuestSlot(guestId, false, { interactive: false });
            slot.classList.add('loadout-preview-card');
            container.appendChild(slot);
        });
    }

    function renderLoadoutGuestCards_horizontal(container, guests, options = {}) {
        if (!container) return;
        const interactive = options.interactive === true;
        guests.forEach((guestId) => {
            const slot = createGuestSlot(guestId, false, { interactive });
            slot.classList.add('loadout-preview-card');
            container.appendChild(slot);
        });
    }

    function renderVenuePreview(venueId) {
        const previewGrid = document.getElementById('venue-preview-grid');
        const previewEmpty = document.getElementById('venue-preview-empty');
        const previewListId = getDefaultGuestListId(venueId);

        previewGrid.innerHTML = '';
        if (!previewListId) {
            previewEmpty.style.display = '';
            return;
        }

        previewEmpty.style.display = 'none';
        const list = Game.GUEST_LISTS[previewListId];
        list.guests.forEach((guestId) => {
            const card = createGuestSlot(guestId, false, { interactive: true, who: 'rival', source: 'venue-preview' });
            card.classList.add('loadout-preview-card');
            previewGrid.appendChild(card);
        });
    }

    function renderVenueSelect() {
        const grid = document.getElementById('venue-select-grid');

        grid.innerHTML = '';
        Object.entries(Game.VENUES).forEach(([id, venue]) => {
            const isEquipped = id === loadoutState.venueId;
            const card = document.createElement('div');
            card.className = 'venue-type-card' + (isEquipped ? ' selected' : '');
            card.dataset.type = id;
            card.innerHTML = `
                <div class="venue-type-emoji">${venue.emoji}</div>
                <div>
                    <h3>${venue.name}${isEquipped ? ' <span class="equipped-badge">EQUIPPED</span>' : ''}</h3>
                    <p>${venue.desc}</p>
                    <div class="venue-stats-preview">
                    </div>
                    <div class="venue-select-pool">${VENUE_POOL_DESC[id]}</div>
                </div>
            `;

            card.addEventListener('click', () => {
                if (id !== loadoutState.venueId) {
                    loadoutState.venueId = id;
                    loadoutState.inventory = [...venue.market];
                    applyGuestList(getDefaultGuestListId(id));
                    selectedVenueType = id;
                }
                renderVenueSelect();
                renderVenuePreview(id);
                renderLoadout();
            });

            grid.appendChild(card);
        });

        renderVenuePreview(loadoutState.venueId);
    }

    function openVenueSelect() {
        const overlay = document.getElementById('venue-select-overlay');
        overlay.style.display = '';
        renderVenueSelect();
    }

    function closeVenueSelect() {
        document.getElementById('venue-select-overlay').style.display = 'none';
    }

    function openDeckManage() {
        resetDeckManageInspectState();
        document.getElementById('deck-manage-overlay').style.display = '';
        renderDeckManage();
    }

    function closeDeckManage() {
        resetDeckManageInspectState();
        document.getElementById('deck-manage-overlay').style.display = 'none';
        renderLoadout();
    }

    function openGuestListManage() {
        document.getElementById('guest-list-manage-overlay').style.display = '';
        renderGuestListManage();
    }

    function closeGuestListManage() {
        document.getElementById('guest-list-manage-overlay').style.display = 'none';
        renderLoadout();
    }

    function renderDeckManage() {
        const overlay = document.getElementById('deck-manage-overlay');
        const panel = overlay.querySelector('.loadout-overlay-panel');
        const body = overlay.querySelector('.deck-manage-body');
        const backBtn = document.getElementById('btn-deck-manage-back');
        const title = overlay.querySelector('.loadout-overlay-top h3');
        const presetsGrid = document.getElementById('deck-presets-grid');
        const presetsSection = presetsGrid.closest('.deck-manage-section');
        const previewSection = document.getElementById('deck-preview-section');
        const inventorySection = document.getElementById('deck-guest-inventory-section');
        const badge = document.getElementById('deck-size-badge');
        const decks = getAllDecks();
        const inspectMode = !!loadoutState.deckInspectMode;

        title.textContent = inspectMode ? 'Deck Builder' : 'Select Deck';
        badge.textContent = inspectMode
            ? `${loadoutState.deck.length}/${DECK_INSPECT_MAX_SIZE} in deck`
            : `${decks.length} presets`;
        badge.className = 'deck-size-badge';
        backBtn.style.display = inspectMode ? '' : 'none';
        panel.classList.toggle('deck-inspect-mode', inspectMode);
        body.classList.toggle('deck-inspect-mode-body', inspectMode);
        if (presetsSection) presetsSection.style.display = inspectMode ? 'none' : '';
        if (inventorySection) inventorySection.style.display = inspectMode ? '' : 'none';
        if (previewSection) previewSection.classList.toggle('deck-preview-locked', inspectMode);

        presetsGrid.innerHTML = '';
        decks.forEach(([id, deck]) => {
            const card = document.createElement('div');
            const selected = id === loadoutState.selectedDeckId;
            card.className = 'venue-type-card' + (selected ? ' selected' : '');
            const emojis = deck.guests.map(g => Game.GUESTS[g].emoji).join('');
            card.innerHTML = `
                <div class="guest-list-card-leading">
                    ${selected ? '<span class="equipped-badge">EQUIPPED</span>' : ''}
                    <div class="venue-type-emoji">🃏</div>
                </div>
                <div>
                    <h3>${deck.name}</h3>
                    <p>${deck.description}</p>
                    <div class="venue-stats-preview">
                        <span class="stat-tag">${deck.guests.length} guests</span>
                        <span class="guest-list-card-emojis">${emojis}</span>
                    </div>
                </div>
            `;
            card.addEventListener('click', () => {
                if (selected && !loadoutState.deckInspectMode) {
                    loadoutState.deckInspectMode = true;
                } else {
                    applyDeck(id);
                }
                renderDeckManage();
                checkStartEnabled();
            });
            presetsGrid.appendChild(card);
        });

        renderDeckPreview();
        if (inspectMode) renderDeckGuestInventory();
    }

    function createDeckManageCard(guestId, options = {}) {
        const { draggable = false, quantity = null } = options;
        const guest = Game.GUESTS[guestId];
        const wrapper = document.createElement('div');
        wrapper.className = 'deck-manage-card';
        if (draggable) {
            wrapper.classList.add('deck-draggable');
            wrapper.draggable = true;
        }

        const nameEl = document.createElement('div');
        nameEl.className = 'deck-card-name' + (Game.getGuestAbility(guest)?.isActive ? ' has-ability' : '');
        nameEl.textContent = guest.name;
        wrapper.appendChild(nameEl);

        if (quantity !== null) {
            const qtyEl = document.createElement('div');
            qtyEl.className = 'deck-card-qty';
            qtyEl.textContent = `x${quantity}`;
            wrapper.appendChild(qtyEl);
        }

        const slot = createGuestSlot(guestId, false, { interactive: false });
        wrapper.appendChild(slot);

        return wrapper;
    }

    function renderGuestListPreview(listId) {
        const previewGrid = document.getElementById('guest-list-preview-grid');
        const previewEmpty = document.getElementById('guest-list-preview-empty');
        const list = Game.GUEST_LISTS[listId];

        previewGrid.innerHTML = '';
        if (!list) {
            previewEmpty.style.display = '';
            return;
        }

        previewEmpty.style.display = 'none';
        list.guests.forEach((guestId) => {
            const card = createDeckManageCard(guestId);
            card.addEventListener('click', () => showGuestAbilityPopup(guestId));
            previewGrid.appendChild(card);
        });
    }

    function parseDeckDragData(event) {
        const raw = event.dataTransfer?.getData('text/plain');
        if (!raw) return null;
        try {
            return JSON.parse(raw);
        } catch {
            return null;
        }
    }

    function onDeckPreviewDrop(event) {
        event.preventDefault();
        const data = parseDeckDragData(event);
        if (!data || loadoutState.deck.length >= DECK_INSPECT_MAX_SIZE) return;

        if (data.from === 'inventory') {
            const currentQty = loadoutState.deckInventoryCounts[data.guestId] || 0;
            if (currentQty <= 0) return;
            loadoutState.deckInventoryCounts[data.guestId] = currentQty - 1;
            loadoutState.deck.push(data.guestId);
            renderDeckManage();
            renderLoadoutDeck();
            checkStartEnabled();
        }
    }

    function onDeckInventoryDrop(event) {
        event.preventDefault();
        const data = parseDeckDragData(event);
        if (!data || data.from !== 'deck') return;

        if (Number.isInteger(data.index) && data.index >= 0 && data.index < loadoutState.deck.length) {
            const [removedGuestId] = loadoutState.deck.splice(data.index, 1);
            if (removedGuestId) {
                loadoutState.deckInventoryCounts[removedGuestId] = (loadoutState.deckInventoryCounts[removedGuestId] || 0) + 1;
            }
            renderDeckManage();
            renderLoadoutDeck();
            checkStartEnabled();
        }
    }

    function renderDeckGuestInventory() {
        const inventoryGrid = document.getElementById('deck-guest-inventory-grid');
        inventoryGrid.innerHTML = '';
        inventoryGrid.ondragover = (event) => event.preventDefault();
        inventoryGrid.ondrop = onDeckInventoryDrop;

        Object.entries(loadoutState.deckInventoryCounts).forEach(([guestId, qty]) => {
            if (qty <= 0) return;
            const card = createDeckManageCard(guestId, { draggable: true, quantity: qty });
            card.addEventListener('dragstart', (event) => {
                event.dataTransfer?.setData('text/plain', JSON.stringify({ from: 'inventory', guestId }));
            });
            inventoryGrid.appendChild(card);
        });
    }

    function renderDeckPreview() {
        const previewGrid = document.getElementById('deck-preview-grid');
        const previewEmpty = document.getElementById('deck-preview-empty');
        const inspectMode = !!loadoutState.deckInspectMode;
        const deck = inspectMode
            ? { guests: loadoutState.deck }
            : Game.DECKS[loadoutState.selectedDeckId];

        previewGrid.innerHTML = '';
        previewGrid.ondragover = null;
        previewGrid.ondrop = null;
        if (!deck) {
            previewEmpty.style.display = '';
            return;
        }

        previewEmpty.style.display = 'none';
        if (inspectMode) {
            previewGrid.ondragover = (event) => event.preventDefault();
            previewGrid.ondrop = onDeckPreviewDrop;
        }

        deck.guests.forEach((guestId, index) => {
            const card = createDeckManageCard(guestId, { draggable: inspectMode });
            if (inspectMode) {
                card.addEventListener('dragstart', (event) => {
                    event.dataTransfer?.setData('text/plain', JSON.stringify({ from: 'deck', guestId, index }));
                });
            } else {
                card.addEventListener('click', () => showTooltipForTarget(card, guestId, { who: 'rival', source: 'deck-preview' }));
            }
            previewGrid.appendChild(card);
        });
    }

    function closeGuestAbilityPopup() {
        if (guestAbilityPopupEl) {
            guestAbilityPopupEl.remove();
            guestAbilityPopupEl = null;
        }
        if (guestAbilityPopupBackdropEl) {
            guestAbilityPopupBackdropEl.remove();
            guestAbilityPopupBackdropEl = null;
        }
    }

    function showGuestAbilityPopup(guestId) {
        const guest = Game.GUESTS[guestId];
        if (!guest) return;

        closeGuestAbilityPopup();

        guestAbilityPopupBackdropEl = document.createElement('button');
        guestAbilityPopupBackdropEl.type = 'button';
        guestAbilityPopupBackdropEl.className = 'guest-ability-popup-backdrop';
        guestAbilityPopupBackdropEl.setAttribute('aria-label', 'Close guest ability popup');
        guestAbilityPopupBackdropEl.addEventListener('click', closeGuestAbilityPopup);

        guestAbilityPopupEl = document.createElement('div');
        guestAbilityPopupEl.className = 'guest-ability-popup';

        const ability = Game.getGuestAbility(guest);
        const abilityHtml = ability
            ? `<div class="guest-ability-popup-title">${ABILITY_PACKAGE_SVG[ability.iconKey] || ''}</div>
               <div class="guest-ability-popup-desc">${escapeHtml(ability.rulesText)}</div>`
            : '<div class="guest-ability-popup-desc">No special ability.</div>';

        guestAbilityPopupEl.innerHTML = `
            <button type="button" class="guest-ability-popup-close" aria-label="Close">✕</button>
            <div class="guest-ability-popup-name">${getTagIconsHtml(guest)} ${guest.name}</div>
            ${abilityHtml}
        `;

        const closeBtn = guestAbilityPopupEl.querySelector('.guest-ability-popup-close');
        if (closeBtn) closeBtn.addEventListener('click', closeGuestAbilityPopup);

        document.body.appendChild(guestAbilityPopupBackdropEl);
        document.body.appendChild(guestAbilityPopupEl);
    }

    function renderGuestListManage() {
        const presetsGrid = document.getElementById('guest-list-presets-grid');
        const badge = document.getElementById('guest-list-size-badge');
        const lists = getGuestListsForVenue(loadoutState.venueId);

        badge.textContent = `${lists.length} presets`;
        badge.className = 'deck-size-badge';

        presetsGrid.innerHTML = '';
        lists.forEach(([id, list]) => {
            const card = document.createElement('div');
            const selected = id === loadoutState.selectedGuestListId;
            card.className = 'venue-type-card' + (selected ? ' selected' : '');
            const emojis = list.guests.map(g => Game.GUESTS[g].emoji).join('');
            card.innerHTML = `
                <div class="guest-list-card-leading">
                    ${selected ? '<span class="equipped-badge">EQUIPPED</span>' : ''}
                    <div class="venue-type-emoji">📜</div>
                </div>
                <div>
                    <h3>${list.name}</h3>
                    <p>${list.description}</p>
                    <div class="venue-stats-preview">
                        <span class="stat-tag">${list.guests.length} guests</span>
                        <span class="guest-list-card-emojis">${emojis}</span>
                    </div>
                </div>
            `;
            card.addEventListener('click', () => {
                applyGuestList(id);
                renderGuestListManage();
                checkStartEnabled();
            });
            presetsGrid.appendChild(card);
        });

        renderGuestListPreview(loadoutState.selectedGuestListId);
    }

    // === Game Menu & Glossary ===
    function openGameMenu() {
        document.getElementById('game-menu-overlay').style.display = '';
    }
    function closeGameMenu() {
        document.getElementById('game-menu-overlay').style.display = 'none';
    }
    function openGlossary() {
        closeGameMenu();
        const overlay = document.getElementById('glossary-overlay');
        overlay.style.display = '';
        buildGlossaryNav();
        // Select first item
        const firstBtn = document.querySelector('.glossary-nav-item:not(.glossary-nav-item--section)');
        if (firstBtn) firstBtn.click();
    }
    function closeGlossary() {
        document.getElementById('glossary-overlay').style.display = 'none';
    }

    const GLOSSARY_SECTIONS = [
        {
            heading: 'Reference',
            items: [
                { id: 'how-to-play', label: 'How to Play' },
                { id: 'abilities', label: 'Abilities' },
            ],
        },
        {
            heading: 'Definitions',
            items: [
                { id: 'tags', label: 'Guest Tags' },
                { id: 'verbs', label: 'Ability Verbs' },
                { id: 'targeting', label: 'Triggers & Targeting' },
                { id: 'terms', label: 'Term Glossary' },
                { id: 'phases', label: 'Game Phases' },
            ],
        },
    ];

    function buildGlossaryNav() {
        const nav = document.getElementById('glossary-nav');
        nav.innerHTML = '';
        GLOSSARY_SECTIONS.forEach((section) => {
            const heading = document.createElement('div');
            heading.className = 'glossary-nav-item glossary-nav-item--section';
            heading.textContent = section.heading;
            nav.appendChild(heading);
            section.items.forEach((item) => {
                const btn = document.createElement('button');
                btn.className = 'glossary-nav-item';
                btn.textContent = item.label;
                btn.dataset.id = item.id;
                btn.addEventListener('click', () => {
                    nav.querySelectorAll('.glossary-nav-item').forEach((b) => b.classList.remove('active'));
                    btn.classList.add('active');
                    renderGlossaryContent(item.id);
                });
                nav.appendChild(btn);
            });
        });
    }

    function renderGlossaryContent(id) {
        const el = document.getElementById('glossary-content');
        switch (id) {
            case 'how-to-play':
                el.innerHTML = `
                    <h4>How to Play</h4>
                    <p><strong>Goal:</strong> Be the first player to reach the point target.</p>
                    <p>Each round has two phases: <strong>Guest Phase</strong> and <strong>Buy Phase</strong>.</p>
                    <p><strong>Guest Phase:</strong> Guests arrive at your venue one at a time. For each guest you decide:</p>
                    <p>• <strong>Admit</strong> — Let them into your house. They add their Money, Points, and Heat to your round totals.</p>
                    <p>• <strong>Use Ability</strong> — If a guest in your house has an <strong>Action (A:)</strong> ability, activate it.</p>
                    <p>• <strong>Close Door</strong> — Stop admitting guests. Your round totals are locked in.</p>
                    <p><strong>Heat &amp; Busting:</strong> Each guest adds Heat. If your Heat exceeds your venue's bust threshold, you <strong>bust</strong> and lose all earnings for the round.</p>
                    <p><strong>Buy Phase:</strong> Spend earned Money to buy new guests for your deck, or purchase upgrades (+1 Slot, +1 Heat Cap).</p>
                    <p><strong>Ability Triggers:</strong> Guests can have abilities that trigger in different ways:</p>
                    <p>• <strong>Action (A:)</strong> — You manually activate this ability during the Guest Phase.</p>
                    <p>• <strong>Arrival</strong> — Triggers automatically when the guest enters your house.</p>
                    <p>• <strong>Departure</strong> — Triggers automatically when the guest leaves your house (Boot, Bounce, Clear).</p>
                    <p>• <strong>Scoring</strong> — Evaluated at the end of the round when points are tallied.</p>
                    <p><strong>House Grid:</strong> Admitted guests sit in a lane. The <strong>Newest</strong> guest is closest to the entry, the <strong>Oldest</strong> is closest to the exit.</p>
                `;
                break;
            case 'abilities': {
                const guests = Game.GUESTS;
                let rows = '';
                Object.keys(guests).forEach((gid) => {
                    const g = guests[gid];
                    if (!g.ability || g.isShopItem) return;
                    rows += `<div class="glossary-ability-row">
                        <span class="glossary-ability-icon">${ABILITY_PACKAGE_SVG[Game.getGuestAbility(g)?.iconKey] || ''}</span>
                        <span class="glossary-ability-desc">${escapeHtml(g.name)} — ${escapeHtml(Game.getGuestAbility(g)?.rulesText || '')}</span>
                    </div>`;
                });
                el.innerHTML = `<h4>All Guest Abilities</h4>${rows}`;
                break;
            }
            case 'tags':
                el.innerHTML = `
                    <h4>Guest Tags</h4>
                    <p>Each guest has one or more tags. Some abilities interact with tags (e.g. Clique scores adjacent guests sharing a tag).</p>
                    <table class="glossary-table">
                        <tr><th>Icon</th><th>Tag</th><th>Flavour</th></tr>
                        <tr><td>${TAG_ICONS.VIP}</td><td>VIP</td><td>High-profile guests that bring points and prestige.</td></tr>
                        <tr><td>${TAG_ICONS.Performer}</td><td>Performer</td><td>Showy guests with flashy abilities and scoring tricks.</td></tr>
                        <tr><td>${TAG_ICONS.Scout}</td><td>Scout</td><td>Intel-gatherers who peek, stack, and control the queue.</td></tr>
                        <tr><td>${TAG_ICONS.Broker}</td><td>Broker</td><td>Money-movers who generate cash and fund your buy phase.</td></tr>
                        <tr><td>${TAG_ICONS.Outlaw}</td><td>Outlaw</td><td>Troublemakers who sabotage opponents and thrive in chaos.</td></tr>
                    </table>
                `;
                break;
            case 'verbs':
                el.innerHTML = `
                    <h4>Ability Verbs</h4>
                    <table class="glossary-table">
                        <tr><th>Verb</th><th>Effect</th></tr>
                        <tr><td>BOOT</td><td>Remove a guest from your house (triggers their Departure abilities)</td></tr>
                        <tr><td>BOUNCE</td><td>Return a guest from your house to the top of your queue (triggers their Departure abilities)</td></tr>
                        <tr><td>CLEAR HOUSE</td><td>Remove all guests from your house</td></tr>
                        <tr><td>NUDGE</td><td>Move a targeted guest 1 slot to the left in your house lane</td></tr>
                        <tr><td>COOL X</td><td>Reduce your Heat by X (min 0)</td></tr>
                        <tr><td>PEEK X</td><td>Reveal the next X guests in your queue</td></tr>
                        <tr><td>PLANT</td><td>Queue a Gatecrasher in opponent's queue</td></tr>
                        <tr><td>PLUS ONE</td><td>Admit the next guest in queue immediately</td></tr>
                        <tr><td>REFRESH</td><td>Make another guest's used Action ability available again</td></tr>
                        <tr><td>SCORE X</td><td>Immediately gain X Points (outside of normal scoring)</td></tr>
                        <tr><td>SCORE GUEST</td><td>Remove a guest from your house and gain their Points now</td></tr>
                        <tr><td>SPIKE X</td><td>Add X Heat to your opponent</td></tr>
                        <tr><td>STACK</td><td>Reveal next 2 guests and choose their order</td></tr>
                        <tr><td>NAME DROP</td><td>Reveal next 3 guests, admit 1 now, reorder the rest</td></tr>
                    </table>
                `;
                break;
            case 'targeting':
                el.innerHTML = `
                    <h4>Triggers & Targeting</h4>
                    <p>Each ability has a <strong>trigger</strong> that determines when it activates:</p>
                    <table class="glossary-table">
                        <tr><th>Trigger</th><th>When it fires</th></tr>
                        <tr><td>Action (A:)</td><td>You choose to activate it during the Guest Phase. Each Action can only be used once per round unless refreshed.</td></tr>
                        <tr><td>Arrival</td><td>Fires automatically when the guest enters your house.</td></tr>
                        <tr><td>Departure</td><td>Fires automatically when the guest leaves your house (via Boot, Bounce, Clear House, or Score Guest).</td></tr>
                        <tr><td>Scoring</td><td>Evaluated at the end of the round during point tallying. Typically grants conditional bonus Points.</td></tr>
                    </table>
                    <p><strong>Targeting:</strong> Abilities like Boot and Bounce let you <strong>choose</strong> which guest in your house to target.</p>
                    <p><strong>Positions:</strong> <strong>Newest</strong> = closest to entry. <strong>Oldest</strong> = closest to exit. Some Scoring abilities care about position (e.g. "if this guest is Newest").</p>
                `;
                break;
            case 'terms':
                el.innerHTML = `
                    <h4>Term Glossary</h4>
                    <table class="glossary-table">
                        <tr><th>Term</th><th>Definition</th></tr>
                        <tr><td>Action (A:)</td><td>An ability you manually activate during the Guest Phase. Used once per round unless refreshed.</td></tr>
                        <tr><td>Arriving Guest</td><td>The guest currently at your door, waiting to be admitted.</td></tr>
                        <tr><td>Bust</td><td>Losing all round earnings because Heat went over the limit.</td></tr>
                        <tr><td>Deck</td><td>The full set of guests you bring into a match.</td></tr>
                        <tr><td>Departure</td><td>An ability trigger that fires when a guest leaves the house (via Boot, Bounce, Clear, or Score Guest).</td></tr>
                        <tr><td>Gatecrasher</td><td>A trouble guest with 1 Heat, 0 Money, 0 Points. Planted by opponents.</td></tr>
                        <tr><td>Heat</td><td>Pressure from guests. If it exceeds your bust threshold, you bust.</td></tr>
                        <tr><td>House</td><td>Your venue's guest lane. Admitted guests sit here left to right.</td></tr>
                        <tr><td>Newest</td><td>The guest closest to the entry (first admitted most recently).</td></tr>
                        <tr><td>Oldest</td><td>The guest closest to the exit (admitted earliest).</td></tr>
                        <tr><td>Queue</td><td>Your draw pile. Guests arrive from the top of the queue.</td></tr>
                        <tr><td>Refresh</td><td>Makes a used Action ability available again this round.</td></tr>
                        <tr><td>Round Money</td><td>Money earned during the current round from abilities and guests.</td></tr>
                        <tr><td>Round Points</td><td>Points earned during the current round.</td></tr>
                        <tr><td>Scoring Ability</td><td>An ability evaluated at round end that grants conditional bonus Points.</td></tr>
                        <tr><td>Slot</td><td>A position in the house grid. Capacity can be increased.</td></tr>
                        <tr><td>Tags</td><td>Categories on guests (VIP, Broker, Performer, Scout, Outlaw). Some abilities interact with tags.</td></tr>
                    </table>
                `;
                break;
            case 'phases':
                el.innerHTML = `
                    <h4>Game Phases</h4>
                    <p><strong>1. Guest Phase</strong></p>
                    <p>Guests arrive one by one. Decide to admit, use abilities, or close the door. Both players act simultaneously.</p>
                    <p><strong>2. Round Results</strong></p>
                    <p>After both players close (or bust), round earnings are tallied and added to permanent totals.</p>
                    <p><strong>3. Buy Phase</strong></p>
                    <p>Spend Money to purchase new guests or upgrades. New guests go into your full deck for future rounds.</p>
                    <p><strong>4. Victory</strong></p>
                    <p>The first player to reach the point target wins. If both reach it in the same round, the higher score wins.</p>
                `;
                break;
            default:
                el.innerHTML = '<p>Select a topic.</p>';
        }
    }

    function handleMenuMainMenu() {
        closeGameMenu();
        if (aiTimerId) { clearTimeout(aiTimerId); aiTimerId = null; }
        Renderer.resetAnimState();
        clearVenueActors();
        gameState = null;
        currentMarket = null;
        roundActionLog = [];
        closeActionLogPopup();
        if (multiplayerSession) { multiplayerSession.close(); multiplayerSession = null; }
        closeWaitingPopup();
        pendingHostMatchConfig = null;
        multiplayerMode = 'single';
        document.getElementById('venue-name-input').value = '';
        document.getElementById('round-count-input').value = String(Game.POINT_TARGET);
        const modeSelect = document.getElementById('game-mode-input');
        if (modeSelect) modeSelect.value = 'single';
        const roundSelect = document.getElementById('round-count-input');
        if (roundSelect) roundSelect.disabled = false;
        const multiplayerFields = document.getElementById('multiplayer-fields');
        if (multiplayerFields) multiplayerFields.style.display = 'none';
        document.querySelectorAll('#arcade-rounds-selector .arcade-sel-btn').forEach(b => {
            b.classList.toggle('active', b.dataset.value === String(Game.POINT_TARGET));
        });
        document.querySelectorAll('#arcade-mode-selector .arcade-sel-btn').forEach(b => {
            b.classList.toggle('active', b.dataset.value === 'single');
        });
        setPartyView('player', false);
        initLoadout();
        switchScreen('title');
    }

    // === Event Listeners ===
    function setupEventListeners() {
        // Title
        document.getElementById('btn-new-game').addEventListener('click', () => {
            switchScreen('setup');
        });
        document.getElementById('btn-how-to-play').addEventListener('click', () => {
            switchScreen('howToPlay');
        });
        document.getElementById('btn-back-to-title').addEventListener('click', () => {
            switchScreen('title');
        });
        document.getElementById('btn-back-to-title-from-setup').addEventListener('click', () => {
            switchScreen('title');
        });

        // Game Menu
        document.getElementById('btn-game-menu').addEventListener('click', openGameMenu);
        document.getElementById('btn-close-game-menu').addEventListener('click', closeGameMenu);
        document.getElementById('game-menu-overlay').addEventListener('click', (e) => {
            if (e.target === e.currentTarget) closeGameMenu();
        });
        document.getElementById('btn-menu-glossary').addEventListener('click', openGlossary);
        document.getElementById('btn-menu-options').addEventListener('click', () => {
            // Options placeholder — close menu for now
            closeGameMenu();
        });
        document.getElementById('btn-menu-main-menu').addEventListener('click', handleMenuMainMenu);

        // Glossary
        document.getElementById('btn-close-glossary').addEventListener('click', closeGlossary);
        document.getElementById('btn-glossary-back').addEventListener('click', () => {
            closeGlossary();
            openGameMenu();
        });
        document.getElementById('glossary-overlay').addEventListener('click', (e) => {
            if (e.target === e.currentTarget) closeGlossary();
        });

        // Setup / Loadout (Arcade Management)
        document.getElementById('btn-change-venue-inline').addEventListener('click', (e) => {
            e.stopPropagation();
            dismissInfoPanelPopup();
            openVenueSelect();
        });
        document.getElementById('loadout-deck-card').addEventListener('click', () => {
            dismissInfoPanelPopup();
            openDeckManage();
        });
        document.getElementById('btn-edit-deck-inline').addEventListener('click', (e) => {
            e.stopPropagation();
            dismissInfoPanelPopup();
            openDeckManage();
        });
        document.getElementById('btn-close-venue-select').addEventListener('click', closeVenueSelect);
        document.getElementById('btn-close-deck-manage').addEventListener('click', closeDeckManage);
        document.getElementById('btn-deck-manage-back').addEventListener('click', () => {
            resetDeckManageInspectState();
            renderDeckManage();
        });
        document.getElementById('btn-close-guest-list-manage').addEventListener('click', closeGuestListManage);

        // Close overlays on background click
        document.getElementById('venue-select-overlay').addEventListener('click', (e) => {
            if (e.target === e.currentTarget) closeVenueSelect();
        });
        document.getElementById('deck-manage-overlay').addEventListener('click', (e) => {
            if (e.target === e.currentTarget) closeDeckManage();
        });
        document.getElementById('guest-list-manage-overlay').addEventListener('click', (e) => {
            if (e.target === e.currentTarget) closeGuestListManage();
        });

        document.getElementById('venue-name-input').addEventListener('input', checkStartEnabled);

        const modeInput = document.getElementById('game-mode-input');
        const multiplayerFields = document.getElementById('multiplayer-fields');
        const roundsInput = document.getElementById('round-count-input');

        function syncModeSettings() {
            const selectedMode = modeInput?.value || 'single';
            const multiplayerSelected = selectedMode === 'host' || selectedMode === 'join';
            if (multiplayerFields) multiplayerFields.style.display = multiplayerSelected ? '' : 'none';
            if (roundsInput) roundsInput.disabled = selectedMode === 'join';
        }

        modeInput?.addEventListener('change', syncModeSettings);
        syncModeSettings();

        // Arcade selector buttons for Point Target
        const roundsSelector = document.getElementById('arcade-rounds-selector');
        if (roundsSelector) {
            const roundBtns = roundsSelector.querySelectorAll('.arcade-sel-btn');
            // Set default active
            roundBtns.forEach(btn => {
                if (btn.dataset.value === (roundsInput?.value || String(Game.POINT_TARGET))) btn.classList.add('active')
                btn.addEventListener('click', () => {
                    roundBtns.forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');
                    if (roundsInput) {
                        roundsInput.value = btn.dataset.value;
                        roundsInput.dispatchEvent(new Event('change'));
                    }
                });
            });
        }

        // Arcade selector buttons for Mode
        const modeSelector = document.getElementById('arcade-mode-selector');
        if (modeSelector) {
            const modeBtns = modeSelector.querySelectorAll('.arcade-sel-btn');
            modeBtns.forEach(btn => {
                if (btn.dataset.value === (modeInput?.value || 'single')) btn.classList.add('active');
                btn.addEventListener('click', () => {
                    modeBtns.forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');
                    if (modeInput) {
                        modeInput.value = btn.dataset.value;
                        modeInput.dispatchEvent(new Event('change'));
                    }
                    syncModeSettings();
                });
            });
        }

        document.getElementById('btn-start-game').addEventListener('click', async () => {
            const rawName = document.getElementById('venue-name-input').value.trim() || 'My Venue';
            const pointTarget = parseInt(document.getElementById('round-count-input').value, 10) || Game.POINT_TARGET;
            const selectedMode = modeInput?.value || 'single';
            multiplayerMode = selectedMode === 'single' ? 'single' : 'multiplayer';
            multiplayerRole = selectedMode === 'join' ? 'join' : 'host';

            if (!isMultiplayer()) {
                startGame(escapeHtml(rawName), loadoutState.venueId, pointTarget);
                return;
            }

            const roomCode = document.getElementById('room-code-input').value.trim();
            if (!roomCode) {
                setMultiplayerStatus('Room code is required.');
                return;
            }

            try {
                setMultiplayerStatus('Connecting to Ably…');
                multiplayerSession = await Multiplayer.createSession({
                    apiKey: ABLY_API_KEY,
                    roomCode,
                    role: multiplayerRole,
                    onEvent: handleRemoteEvent,
                });
                setMultiplayerStatus('Connected.');

                if (multiplayerRole === 'host') {
                    pendingHostMatchConfig = {
                        name: escapeHtml(rawName),
                        venueType: loadoutState.venueId,
                        pointTarget,
                    };
                    showWaitingPopup('Waiting');
                    setMultiplayerStatus('Waiting for another player...');
                } else {
                    setMultiplayerStatus('Connected. Waiting for host…');
                    multiplayerSession.publish('player-joined', {
                        profile: {
                            name: escapeHtml(rawName),
                            venueId: loadoutState.venueId,
                            deck: [...(loadoutState?.deck || [])],
                            guestList: [...(loadoutState?.guestList || [])],
                        },
                    });
                }
            } catch (err) {
                setMultiplayerStatus(err?.message || 'Unable to connect to Ably.');
            }
        });

        bindPartyCarouselInteractions();
        bindHouseGridSlotDelegates();

        const feedbackBars = [document.getElementById('player-feedback'), document.getElementById('rival-feedback')].filter(Boolean);
        feedbackBars.forEach((bar) => {
            bar.addEventListener('click', (e) => {
                e.stopPropagation();
                showActionLogPopup(bar);
            });
        });


        // Guest phase controls
        const bindDoorActivation = (selector, handler) => {
            const door = document.querySelector(selector);
            if (!door) return;
            door.addEventListener('pointerup', handler);
            door.addEventListener('click', (event) => {
                if (event.detail !== 0) return;
                handler(event);
            });
        };
        bindDoorActivation('#player-door', handleAdmit);
        bindDoorActivation('#player-door-card', handleAdmit);
        bindDoorActivation('#player-exit', handleCloseDoor);
        bindDoorActivation('#player-exit-card', handleCloseDoor);

        // Round results
        document.getElementById('btn-next-phase').addEventListener('click', handleNextPhase);

        // Buy phase
        document.getElementById('btn-done-shopping').addEventListener('click', handleDoneShopping);
        document.getElementById('shop-inspect-toggle').addEventListener('click', (event) => {
            event.stopPropagation();
            if (shopInspectMode) {
                deactivateShopInspectMode();
            } else {
                activateShopInspectMode();
            }
        });

        // Game over
        document.getElementById('btn-play-again').addEventListener('click', () => {
            if (aiTimerId) { clearTimeout(aiTimerId); aiTimerId = null; }
            Renderer.resetAnimState();
            clearVenueActors();
            gameState = null;
            currentMarket = null;
            roundActionLog = [];
            closeActionLogPopup();
            if (multiplayerSession) { multiplayerSession.close(); multiplayerSession = null; }
            closeWaitingPopup();
            pendingHostMatchConfig = null;
            multiplayerMode = 'single';
            document.getElementById('venue-name-input').value = '';
            document.getElementById('round-count-input').value = String(Game.POINT_TARGET);
            const modeSelect = document.getElementById('game-mode-input');
            if (modeSelect) modeSelect.value = 'single';
            const roundSelect = document.getElementById('round-count-input');
            if (roundSelect) roundSelect.disabled = false;
            const multiplayerFields = document.getElementById('multiplayer-fields');
            if (multiplayerFields) multiplayerFields.style.display = 'none';
            // Reset arcade selector buttons
            document.querySelectorAll('#arcade-rounds-selector .arcade-sel-btn').forEach(b => {
                b.classList.toggle('active', b.dataset.value === String(Game.POINT_TARGET));
            });
            document.querySelectorAll('#arcade-mode-selector .arcade-sel-btn').forEach(b => {
                b.classList.toggle('active', b.dataset.value === 'single');
            });
            setPartyView('player', false);
            initLoadout();
            switchScreen('title');
        });

        // Remove tooltip on any click outside
        document.addEventListener('click', (e) => {
            if (tooltipEl &&
                !e.target.closest('.guest-slot') &&
                !e.target.closest('.shop-card-wrapper') &&
                !e.target.closest('.deck-manage-card') &&
                !e.target.closest('.guest-tooltip')) {
                dismissInfoPanelPopup();
            }
            if (iconTooltipEl && !e.target.closest('.arriving-emoji.has-ability') && !e.target.closest('.slot-emoji.has-ability') && !e.target.closest('.effect-tooltip')) {
                removeIconTooltip();
            }
            if (actionLogPopupEl && !e.target.closest('.action-log-popup') && !e.target.closest('.venue-feedback')) {
                closeActionLogPopup();
            }
        });

        document.addEventListener('keydown', (e) => {
            if (tooltipEl) {
                dismissInfoPanelPopup();
            }
            if (e.key === 'Escape') {
                if (document.getElementById('glossary-overlay').style.display !== 'none') {
                    closeGlossary(); return;
                }
                if (document.getElementById('game-menu-overlay').style.display !== 'none') {
                    closeGameMenu(); return;
                }
                if (guestAbilityPopupEl) { closeGuestAbilityPopup(); return; }
                if (actionLogPopupEl) { closeActionLogPopup(); }
            }
        });
    }

    function checkStartEnabled() {
        const nameOk = document.getElementById('venue-name-input').value.trim().length > 0;
        const deckOk = loadoutState && loadoutState.deck.length >= MIN_DECK_SIZE;
        const guestListOk = loadoutState && loadoutState.guestList.length >= MIN_DECK_SIZE;
        document.getElementById('btn-start-game').disabled = !(nameOk && deckOk && guestListOk);
    }

    function preloadVenueBackground() {
        if (venueBackgroundPreloadImage) return;
        const start = performance.now();
        venueBackgroundPreloadImage = new Image();
        venueBackgroundPreloadImage.decoding = 'async';
        venueBackgroundPreloadImage.src = VENUE_BACKGROUND_IMAGE_SRC;
        venueBackgroundPreloadImage.decode?.()
            .then(() => {
                performanceRuntime?.recordHitch({
                    assetId: 'image:venue-background',
                    shaderId: 'venue-bg',
                    scene: currentScreen,
                    matchContext: gameState?.phase || 'menu',
                    durationMs: performance.now() - start,
                });
            })
            .catch(() => {});
    }

    // === Init ===
    function init() {
        hydratePerformanceRuntime();
        preloadVenueBackground();
        const loadingPlan = performanceRuntime?.planShaderPrewarm('loading') || [];
        const warmupSprites = loadingPlan
            .filter((asset) => asset.id.startsWith('sprite:'))
            .slice(0, 8)
            .map((asset) => asset.id.replace('sprite:', ''));
        scheduleSpriteWarmup(warmupSprites);
        initLoadout();
        setupEventListeners();
        setupVenueGeometryInvalidation();
        setupDanceSignButton();
        applyPartyView(false);
        startAnimLoop();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
