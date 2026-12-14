/* ==========================================================================
   서비스 워커 — 네트워크 우선(Network-first)
   --------------------------------------------------------------------------
   매일 새로 올라오는 큐티·성경 자료와 음성이 늘 최신이어야 하므로,
   인터넷이 있으면 항상 새로 받고, 없을 때만 캐시로 대신한다.
   (오래된 캐시가 새 말씀을 가리는 일이 없도록)
   ========================================================================== */

var VERSION = 'cell-qt-v1';
var SHELL = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './js/config.js',
  './js/util.js',
  './js/db.js',
  './js/audio.js',
  './js/qt.js',
  './js/bible.js',
  './js/community.js',
  './js/meeting.js',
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
        return cache.add(url).catch(function () { /* skip */ });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key !== VERSION) return caches.delete(key);
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

function fetchWithTimeout(request, ms) {
  return new Promise(function (resolve, reject) {
    var timer = setTimeout(function () { reject(new Error('timeout')); }, ms);
    fetch(request).then(function (res) {
      clearTimeout(timer);
      resolve(res);
    }).catch(function (err) {
      clearTimeout(timer);
      reject(err);
    });
  });
}

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;

  var url = new URL(request.url);
  if (url.origin !== self.location.origin) return;          // 폰트 등 외부 자원은 그대로
  if (url.pathname.indexOf('/audio/') >= 0) return;        // 음성은 브라우저가 직접(구간 요청 유지)
  if (request.headers.has('range')) return;

  // 화면 이동은 인터넷이 느릴 때 캐시로 먼저 열어 준다
  if (request.mode === 'navigate') {
    event.respondWith(
      fetchWithTimeout(request, NET_TIMEOUT)
        .then(function (res) { return res; })
        .catch(function () {
          return caches.match('./index.html').then(function (hit) {
            return hit || caches.match('./') || Response.error();
          });
        })
    );
    return;
  }

  event.respondWith(
    fetch(request)
      .then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(VERSION).then(function (cache) { cache.put(request, copy); });
        }
        return res;
      })
      .catch(function () {
        return caches.match(request).then(function (hit) {
          if (hit) return hit;
          return new Response('', { status: 504, statusText: 'offline' });
        });
      })
  );
});

