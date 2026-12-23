/* ==========================================================================
   서비스 워커 — 네트워크 우선(Network-first) + 캐시 우회
   --------------------------------------------------------------------------
   매일 새로 올라오는 큐티·성경 자료와 음성이 늘 최신이어야 하고,
   코드(HTML/JS/CSS)를 고쳐 올렸을 때도 새로고침 한 번에 새 화면이 떠야 한다.
   그래서 인터넷이 있으면 항상 서버에 물어보고(cache: 'no-cache'),
   없을 때만 캐시로 대신한다.
   ========================================================================== */

var VERSION = 'cell-qt-v42';
var SHELL = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './js/config.js',
  './js/util.js',
  './js/lock.js',
  './js/db.js',
  './js/audio.js',
  './js/qt.js',
  './js/bible.js',
  './js/community.js',
  './js/feed.js',
  './js/prayer.js',
  './js/meeting.js',
  './js/attendance.js',
  './js/leader.js',
  './js/app.js',
  './icons/icon-192.png',
  './icons/apple-touch-icon-180.png',
  './icons/favicon.svg'
];

var NET_TIMEOUT = 4000;

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(VERSION).then(function (cache) {
      // 하나가 실패해도 설치가 통째로 깨지지 않게 하나씩 담는다
      return Promise.all(SHELL.map(function (url) {
        return cache.add(new Request(url, { cache: 'no-cache' })).catch(function () { /* skip */ });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key !== VERSION) return caches.delete(key);   // 구버전 캐시는 모두 버린다
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

/* 캐시에는 ?v=... 를 떼고 담는다 — 새로 배포해도 옛 주소가 쌓이지 않게 */
function cacheKeyFor(url) {
  var u = new URL(url);
  u.searchParams.delete('v');
  return u.toString();
}

function fetchWithTimeout(request, ms, init) {
  return new Promise(function (resolve, reject) {
    var timer = setTimeout(function () { reject(new Error('timeout')); }, ms);
    fetch(request, init).then(function (res) {
      clearTimeout(timer);
      resolve(res);
    }).catch(function (err) {
      clearTimeout(timer);
      reject(err);
    });
  });
}

var MEDIA_RE = /\.(mp3|m4a|aac|wav|ogg|oga|mp4|m4v|webm)$/i;

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;

  var url = new URL(request.url);
  if (url.origin !== self.location.origin) return;          // 폰트 등 외부 자원은 그대로

  /* 음성·영상은 서비스 워커가 아예 손대지 않는다.
     iOS Safari는 <audio>를 'Range: bytes=...' 요청 + 206 응답으로 조금씩 받아 재생한다.
     서비스 워커가 그 요청을 가로채면 구간 요청이 깨져 재생이 중간에 멈춘다.
     그래서 주소(/audio/), 확장자, Range 헤더, 요청 종류 중 하나라도 걸리면 그냥 통과시킨다. */
  if (url.pathname.indexOf('/audio/') >= 0) return;
  if (MEDIA_RE.test(url.pathname)) return;
  if (request.headers.has('range')) return;
  if (request.destination === 'audio' || request.destination === 'video') return;

  // 화면 이동도 서버에 먼저 물어보고, 느리거나 끊겼을 때만 캐시로 연다
  if (request.mode === 'navigate') {
    event.respondWith(
      fetchWithTimeout(request, NET_TIMEOUT, { cache: 'no-cache' })
        .then(function (res) {
          if (res && res.ok) {
            var copy = res.clone();
            var key = cacheKeyFor(request.url);
            caches.open(VERSION).then(function (cache) { cache.put(key, copy); });
          }
          return res;
        })
        .catch(function () {
          return caches.match('./index.html', { ignoreSearch: true }).then(function (hit) {
            return hit || caches.match('./', { ignoreSearch: true }) || Response.error();
          });
        })
    );
    return;
  }

  event.respondWith(
    fetch(request, { cache: 'no-cache' })                  // 브라우저 HTTP 캐시를 건너뛰고 새로 받는다
      .then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          var key = cacheKeyFor(request.url);
          caches.open(VERSION).then(function (cache) { cache.put(key, copy); });
        }
        return res;
      })
      .catch(function () {
        return caches.match(request, { ignoreSearch: true }).then(function (hit) {
          if (hit) return hit;
          return new Response('', { status: 504, statusText: 'offline' });
        });
      })
  );
});
