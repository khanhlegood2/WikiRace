// Game9KWikiRace languages: every word the players see, in English and Vietnamese.
'use strict';

const LANGS = {
  en: { label: 'English', short: 'EN', htmlLang: 'en', wiki: 'en', wikiHost: 'en.wikipedia.org', mainPage: 'Main Page', title: 'Game9KWikiRace', desc: 'A party game for desktop browsers. Race your friends from one Wikipedia article to another using only the links.' },
  vi: { label: 'Tiếng Việt', short: 'VI', htmlLang: 'vi', wiki: 'vi', wikiHost: 'vi.wikipedia.org', mainPage: 'Trang Chính', title: 'Game9KWikiRace – Đua Wiki', desc: 'Trò chơi đua chữ cho trình duyệt máy tính. Đua cùng bạn bè từ bài viết Wikipedia này sang bài khác, chỉ dùng các liên kết.' },
};

// {name}-style placeholders are filled in by t(). Words that change form with a number
// get a singular and a plural key ('click' / 'clicks') and are picked with w().
const STRINGS = {
  en: {
    tagline: 'Race your friends from one Wikipedia article to another, using only the links.',
    nameLabel: 'Your name',
    namePlaceholder: 'What should we call you?',
    createBtn: 'Create a room',
    or: 'or',
    codePlaceholder: 'Code',
    codeLabel: 'Room code',
    joinBtn: 'Join',
    foot: 'Articles load live from Wikipedia and are available under the Creative Commons Attribution-ShareAlike 4.0 License. Game9KWikiRace is not affiliated with Wikipedia or the Wikimedia Foundation.',

    roomCode: 'Room code',
    copyLink: 'Copy invite link',
    scanTitle: 'Scan to join',
    scanHint: 'Point a phone camera at the code to open this room there. No code yet? The camera still opens the game, ready for one.',
    scanBtn: 'QR code',
    scanClose: 'Close',
    playersOne: 'Just you so far',
    players: '{n} players in the room',
    host: 'host',
    theHost: 'the host',
    you: 'you',
    settings: 'Game settings',
    timeLimit: 'Time limit per round',
    pointsPerSecond: 'Points per second',
    min1: '1 minute',
    min2: '2 minutes',
    min3: '3 minutes',
    min5: '5 minutes',
    min10: '10 minutes',
    minute: 'minute',
    minutes: 'minutes',
    startRace: 'Start the race',
    startAlone: 'You can start alone to try it out, or wait for friends to join.',
    waitingStart: 'Waiting for {host} to start the race.',
    joinedLate: 'You are in! The round is already running: start from the same article and you get the full time limit from now. Reach the target and this round scores you; if you do not, it simply does not count against you, and the next round does.',

    roundOf: 'Round {n} of {total}',
    endRound: 'End round',
    scanPlay: 'Join by QR',
    startAt: 'Start at',
    getTo: 'Get to',

    roundResults: 'Round {n} results',
    click: 'click',
    clicks: 'clicks',
    seconds: 'seconds',
    dnf: 'DNF',
    awayLabel: 'away',
    outOfTime: 'out of time',
    points: 'points',
    totalSoFar: 'total so far',
    avgSoFar: 'average so far',
    pointsPerRound: 'points a round',
    lateTag: 'joined late',
    lateTagRound: 'came in mid-round',
    lateTitle: 'Joined after the game had started, so they have raced fewer rounds. The board compares averages, not totals.',
    lateTitleRound: 'Walked in while this round was already running: they started on the same article with the same clock, and are scored here only if they arrived at the target.',
    startRound: 'Start round {n}',
    showFinal: 'Show final results',
    waitingNext: 'Waiting for {host} to start the next round.',
    waitingFinal: 'Waiting for {host} to show the final results.',
    noRoundForYou: 'You joined after this round began and did not reach the target, so it did not score you. The next round counts.',
    doneLine: '{clicks} in {secs}s',

    wins: '{name} wins!',
    winsSub: '{points} points a round over {rounds}, the lowest average in the room',
    round: 'round',
    rounds: 'rounds',
    finished: 'finished',
    fastest: 'Fastest',
    fewestClicks: 'Fewest clicks',
    fastestHow: '{secs} seconds over {n} {word}',
    fewestHow: '{n} {word} over {rounds}',
    noneTitle: 'Nobody reached a target',
    noneHow: 'Fastest and fewest clicks go unawarded this game.',
    playAgain: 'Play again',
    scanLater: 'The race is on: a phone that scans now still gets in, and is scored from the next round.',
    waitingAgain: 'Waiting for {host} to start another game.',

    rule: 'Score = clicks + {factor} × seconds. Lowest score wins. Anyone who has not arrived after {limit} {word} is scored at the full time limit plus {penalty} points. Anyone may join at any time: a late arrival starts on the same article, gets the full clock from the moment they arrive, and is ranked by their average round — so skill, not an early arrival, decides the board.',
    madeIt: '{name} made it in {n} {word}.',
    reached: 'You reached {target} in {n} {word} and {secs} seconds. Waiting for everyone else.',
    timeUp: 'Time is up. Adding up the scores.',
    loadingFailed: 'That article would not load. Try the link again or pick another.',
    startFailed: 'The starting article would not load. Check your connection.',
    inviteCopied: 'Invite link copied.',
    copyManual: 'Copy this link: {link}',

    soundOn: 'Sound on',
    soundOff: 'Sound off',
    langTitle: 'Language',
    hostPicksLang: 'The host picks the language for the room.',
    langChanged: 'The host switched the room to {lang}.',
    langLocked: 'The language is fixed once a round starts. You can change it in the waiting room.',

    errNoLibrary: 'The connection library did not load. Check your internet connection and reload the page.',
    errNoName: 'Type a name first.',
    errBadCode: 'Enter the four-letter room code from your host.',
    errRoomOpen: 'Could not open a room. Check your internet connection and try again.',
    errServiceDropped: 'Connection to the room service dropped. Players already here can keep playing.',
    errRoomBusy: 'That room name is busy. Try creating the room again.',
    errNoRoom: 'No room has that code. Check it with your host.',
    errConnect: 'Could not connect. Check your internet connection and try again.',

    rejectFull: 'That room is full.',
    rejectOther: 'The host turned down the connection.',
    errLostRoom: 'Lost the room. Nobody in it could take over hosting.',
    errHostLeft: 'The host left. Reconnecting to the room…',
    hostMoved: '{name} is hosting now. The room carried on where it was.',
    youHostNow: 'You are hosting now: the room carried on where it was.',
    camTitle: 'Camera',
    camOn: 'Camera on — click to turn it off',
    camOff: 'Camera off — click to turn it on',
    camYou: 'You',
    camOnToast: 'Camera on. Your picture is visible to everyone in the room.',
    camOffToast: 'Camera off.',
    camDenied: 'The browser did not allow the camera. Allow camera and microphone access, then try again.',
    camFailed: 'No camera or microphone was found.',
    camUnsupported: 'This browser cannot share a camera. Try a recent Chrome, Edge, Firefox or Safari.',
    micTitle: 'Microphone',
    micOn: 'Microphone on — click to mute',
    micOff: 'Microphone muted — click to unmute',
    micOnToast: 'Microphone on.',
    micOffToast: 'Microphone muted.',
    micNoCam: 'Turn the camera on first: it asks for the microphone as well.',
    camFull: 'Four cameras are already on. Wait for one to go off, or ask the host to allow more.',
    mediaBlocked: 'The host has turned cameras and microphones off for this room.',
    hiTitle: 'Highlight a passage',
    hiSelect: 'Select a passage in the article first, then press highlight.',
    hiBlocked: 'The host has turned highlighting off for this room.',
    hiPlaying: 'You can highlight during a round.',
    allowHead: 'What the room may use',
    allowMedia: 'Camera and microphone',
    allowMediaSub: 'up to four people at a time',
    allowHi: 'Highlighting',
    allowHiSub: 'mark a passage so the room sees it',
    allowOffMedia: 'The host turned cameras off',
    allowOffHi: 'The host turned highlighting off',

    credit: 'From Wikipedia, the free encyclopedia',
    license: 'Text from Wikipedia, available under the Creative Commons Attribution-ShareAlike 4.0 License.',
    away: 'away',
  },
  vi: {
    tagline: 'Đua cùng bạn bè từ bài viết Wikipedia này sang bài viết khác, chỉ bằng những liên kết.',
    nameLabel: 'Tên của bạn',
    namePlaceholder: 'Gọi bạn là gì nhỉ?',
    createBtn: 'Tạo phòng',
    or: 'hoặc',
    codePlaceholder: 'Mã',
    codeLabel: 'Mã phòng',
    joinBtn: 'Vào phòng',
    foot: 'Bài viết được tải trực tiếp từ Wikipedia và phát hành theo giấy phép Creative Commons Attribution-ShareAlike 4.0. Game9KWikiRace không liên kết với Wikipedia hay Quỹ Wikimedia.',

    roomCode: 'Mã phòng',
    copyLink: 'Sao chép liên kết mời',
    scanTitle: 'Quét mã để vào phòng',
    scanHint: 'Đưa camera điện thoại vào mã QR để mở phòng này trên máy đó. Chưa có mã phòng? Camera vẫn mở được game để nhập mã.',
    scanBtn: 'Mã QR',
    scanClose: 'Đóng',
    playersOne: 'Mới chỉ có bạn',
    players: '{n} người chơi trong phòng',
    host: 'chủ phòng',
    theHost: 'chủ phòng',
    you: 'bạn',
    settings: 'Cài đặt trận đấu',
    timeLimit: 'Thời gian mỗi vòng',
    pointsPerSecond: 'Điểm mỗi giây',
    min1: '1 phút',
    min2: '2 phút',
    min3: '3 phút',
    min5: '5 phút',
    min10: '10 phút',
    minute: 'phút',
    minutes: 'phút',
    startRace: 'Bắt đầu cuộc đua',
    startAlone: 'Bạn có thể bắt đầu một mình để thử, hoặc đợi bạn bè vào chơi.',
    waitingStart: 'Đang đợi {host} bắt đầu cuộc đua.',
    joinedLate: 'Bạn đã vào phòng! Vòng đang chạy: hãy bắt đầu từ bài viết chung, và bạn có trọn thời gian tính từ lúc này. Về đích thì vòng này tính điểm cho bạn; không kịp thì vòng này không trừ gì của bạn, và vòng sau vẫn tính.',

    roundOf: 'Vòng {n}/{total}',
    endRound: 'Kết thúc vòng',
    scanPlay: 'Vào bằng mã QR',
    startAt: 'Xuất phát từ',
    getTo: 'Đến được',

    roundResults: 'Kết quả vòng {n}',
    click: 'lần nhấp',
    clicks: 'lần nhấp',
    seconds: 'giây',
    dnf: 'DNF',
    awayLabel: 'vắng',
    outOfTime: 'không kịp về',
    points: 'điểm',
    totalSoFar: 'tổng đến giờ',
    avgSoFar: 'trung bình đến giờ',
    pointsPerRound: 'điểm mỗi vòng',
    lateTag: 'vào sau',
    lateTagRound: 'vào giữa ván',
    lateTitle: 'Vào sau khi ván đã bắt đầu nên đã đua ít vòng hơn. Bảng so sánh điểm trung bình, không cộng dồn.',
    lateTitleRound: 'Vào khi ván này đang chạy: vẫn bắt đầu từ bài chung với đủ thời gian, và chỉ được tính cho ván này nếu về đích.',
    startRound: 'Bắt đầu vòng {n}',
    showFinal: 'Xem kết quả chung cuộc',
    waitingNext: 'Đang đợi {host} bắt đầu vòng tiếp theo.',
    waitingFinal: 'Đang đợi {host} công bố kết quả chung cuộc.',
    noRoundForYou: 'Bạn vào sau khi vòng này bắt đầu và chưa về đích, nên vòng này không tính điểm cho bạn. Vòng sau sẽ tính.',
    doneLine: '{clicks} trong {secs} giây',

    wins: '{name} thắng!',
    winsSub: '{points} điểm mỗi vòng, tính trên {rounds}, trung bình thấp nhất phòng',
    round: 'vòng',
    rounds: 'vòng',
    finished: 'về đích',
    fastest: 'Nhanh nhất',
    fewestClicks: 'Ít nhấp nhất',
    fastestHow: 'Tổng {secs} giây sau {n} {word}',
    fewestHow: 'Tổng {n} {word} sau {rounds}',
    noneTitle: 'Không ai về đích',
    noneHow: 'Trận này không có giải nhanh nhất và ít nhấp nhất.',
    playAgain: 'Chơi lại',
    scanLater: 'Trận đang diễn ra: quét bây giờ vẫn vào được phòng, và được tính điểm từ vòng sau.',
    waitingAgain: 'Đang đợi {host} bắt đầu trận mới.',

    rule: 'Điểm = số lần nhấp + {factor} × số giây. Điểm thấp nhất thắng. Ai chưa về đích sau {limit} {word} sẽ bị tính trọn thời gian giới hạn cộng thêm {penalty} điểm. Ai cũng có thể vào phòng bất cứ lúc nào: người vào sau bắt đầu từ bài viết chung, có trọn đồng hồ từ lúc vào, và được xếp hạng theo điểm trung bình mỗi vòng — kỹ năng quyết định thứ hạng, không phải ai vào trước.',
    madeIt: '{name} đã về đích với {n} {word}.',
    reached: 'Bạn đã đến {target} chỉ với {n} {word}, trong {secs} giây. Đang đợi mọi người.',
    timeUp: 'Hết giờ. Đang tổng kết điểm.',
    loadingFailed: 'Không tải được bài viết này. Hãy thử lại liên kết hoặc chọn liên kết khác.',
    startFailed: 'Không tải được bài viết xuất phát. Hãy kiểm tra kết nối mạng.',
    inviteCopied: 'Đã sao chép liên kết mời.',
    copyManual: 'Hãy sao chép liên kết này: {link}',

    soundOn: 'Âm thanh: bật',
    soundOff: 'Âm thanh: tắt',
    langTitle: 'Ngôn ngữ',
    hostPicksLang: 'Chủ phòng chọn ngôn ngữ cho cả phòng.',
    langChanged: 'Chủ phòng đã chuyển phòng sang {lang}.',
    langLocked: 'Ngôn ngữ được cố định khi vòng chơi bắt đầu. Bạn có thể đổi ở phòng chờ.',

    errNoLibrary: 'Không tải được thư viện kết nối. Hãy kiểm tra mạng và tải lại trang.',
    errNoName: 'Hãy nhập tên trước đã.',
    errBadCode: 'Hãy nhập mã phòng gồm bốn chữ cái mà chủ phòng đã chia sẻ.',
    errRoomOpen: 'Không mở được phòng. Hãy kiểm tra mạng và thử lại.',
    errServiceDropped: 'Đã mất kết nối tới máy chủ phòng chơi. Những người đang trong phòng vẫn chơi tiếp được.',
    errRoomBusy: 'Tên phòng này đang bận. Hãy thử tạo lại phòng.',
    errNoRoom: 'Không có phòng nào với mã đó. Hãy hỏi lại chủ phòng.',
    errConnect: 'Không kết nối được. Hãy kiểm tra mạng và thử lại.',

    rejectFull: 'Phòng đã đầy.',
    rejectOther: 'Chủ phòng đã từ chối kết nối.',
    errLostRoom: 'Đã mất phòng. Không ai trong phòng tiếp quản được vai chủ phòng.',
    errHostLeft: 'Chủ phòng đã rời đi. Đang kết nối lại vào phòng…',
    hostMoved: 'Giờ {name} là chủ phòng. Phòng vẫn tiếp tục đúng chỗ đang chơi.',
    youHostNow: 'Bạn là chủ phòng bây giờ: phòng vẫn tiếp tục đúng chỗ đang chơi.',
    camTitle: 'Camera',
    camOn: 'Camera đang bật — bấm để tắt',
    camOff: 'Camera đang tắt — bấm để bật',
    camYou: 'Bạn',
    camOnToast: 'Đã bật camera. Mọi người trong phòng đều thấy hình của bạn.',
    camOffToast: 'Đã tắt camera.',
    camDenied: 'Trình duyệt chưa cho phép dùng camera. Hãy cho phép camera và micro rồi thử lại.',
    camFailed: 'Không tìm thấy camera hoặc micro.',
    camUnsupported: 'Trình duyệt này không chia sẻ được camera. Hãy dùng Chrome, Edge, Firefox hoặc Safari bản mới.',
    micTitle: 'Micro',
    micOn: 'Micro đang bật — bấm để tắt tiếng',
    micOff: 'Micro đang tắt tiếng — bấm để bật lại',
    micOnToast: 'Đã bật micro.',
    micOffToast: 'Đã tắt tiếng micro.',
    micNoCam: 'Hãy bật camera trước: micro được xin quyền cùng lúc.',
    camFull: 'Đã có bốn camera bật. Chờ một người tắt, hoặc xin chủ phòng cho phép thêm.',
    mediaBlocked: 'Chủ phòng đã tắt camera và micro của phòng này.',
    hiTitle: 'Tô sáng một đoạn',
    hiSelect: 'Hãy bôi đen một đoạn trong bài trước, rồi bấm tô sáng.',
    hiBlocked: 'Chủ phòng đã tắt tính năng tô sáng của phòng này.',
    hiPlaying: 'Chỉ tô sáng được trong lúc đang đua.',
    allowHead: 'Phòng được dùng những gì',
    allowMedia: 'Camera và micro',
    allowMediaSub: 'tối đa bốn người cùng lúc',
    allowHi: 'Tô sáng',
    allowHiSub: 'đánh dấu một đoạn để cả phòng thấy',
    allowOffMedia: 'Chủ phòng đã tắt camera',
    allowOffHi: 'Chủ phòng đã tắt tô sáng',

    credit: 'Từ Wikipedia, bách khoa toàn thư mở',
    license: 'Nội dung lấy từ Wikipedia, phát hành theo giấy phép Creative Commons Attribution-ShareAlike 4.0.',
    away: 'vắng mặt',
  },
};

// Copy for the messages the host sends to other players; follows the language of that round.
const SERVER_STRINGS = {
  en: { full: 'That room is full.', defaultName: 'Player' },
  vi: { full: 'Phòng đã đầy.', defaultName: 'Người chơi' },
};

const LANG_STORE_KEY = 'wr-lang';
const readLang = () => { try { return localStorage.getItem(LANG_STORE_KEY); } catch { return null; } };
const writeLang = l => { try { localStorage.setItem(LANG_STORE_KEY, l); } catch {} };
// A scanned invite link carries the room's language, so the phone opens in it: ?lang=vi.
const LINK_LANG = (() => {
  try { return new URLSearchParams(location.search).get('lang'); } catch { return null; }
})();
const STORED_LANG = readLang();
const INITIAL_LANG = LANGS[LINK_LANG] ? LINK_LANG
  : LANGS[STORED_LANG] ? STORED_LANG
  : (String(navigator.language || '').toLowerCase().startsWith('vi') ? 'vi' : 'en');

let lang = INITIAL_LANG;
if (LANGS[LINK_LANG] && LINK_LANG !== STORED_LANG) writeLang(LINK_LANG);

// t('key', { name: 'An' }) — a missing key falls back to English, then to the key itself
function t(key, vars) {
  let s = STRINGS[lang] && STRINGS[lang][key] != null ? STRINGS[lang][key] : STRINGS.en[key];
  if (s == null) return key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
  return s;
}
// w('click', 3) -> "clicks" in English, "lần nhấp" in Vietnamese
function w(key, n) { return t(n === 1 ? key : `${key}s`); }
const fmtNum = n => new Intl.NumberFormat(LANGS[lang].htmlLang).format(n);
const numWord = (n, key) => `${fmtNum(n)} ${w(key, n)}`;

// Copy the data-i18n attributes of index.html into the page.
function applyStaticI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-placeholder]').forEach(el => { el.placeholder = t(el.dataset.i18nPlaceholder); });
  root.querySelectorAll('[data-i18n-aria]').forEach(el => { el.setAttribute('aria-label', t(el.dataset.i18nAria)); el.title = t(el.dataset.i18nAria); });
}

function syncLangButtons() {
  document.querySelectorAll('.langSwitch [data-lang]').forEach(btn => {
    const on = btn.dataset.lang === lang;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', String(on));
  });
}

function setLang(next) {
  if (!LANGS[next] || next === lang) return;
  lang = next;
  writeLang(lang);
  document.documentElement.lang = LANGS[lang].htmlLang;
  document.title = LANGS[lang].title;
  document.querySelector('meta[name="description"]')?.setAttribute('content', LANGS[lang].desc);
  document.body.dataset.lang = lang;
  applyStaticI18n();
  syncLangButtons();
  // screens draw their own text; let the app redraw whatever is on screen
  document.dispatchEvent(new CustomEvent('langchange', { detail: lang }));
}

// Runs before the app script loads: sets <html lang>, the title and the static copy.
function initLangSwitch() {
  document.documentElement.lang = LANGS[lang].htmlLang;
  document.title = LANGS[lang].title;
  document.querySelector('meta[name="description"]')?.setAttribute('content', LANGS[lang].desc);
  document.body.dataset.lang = lang;
  applyStaticI18n();
  syncLangButtons();
  // The app decides when a change is allowed, so the buttons only announce the pick.
  document.querySelectorAll('.langSwitch [data-lang]').forEach(btn => {
    btn.addEventListener('click', () => document.dispatchEvent(new CustomEvent('langpicked', { detail: btn.dataset.lang })));
  });
}
initLangSwitch();