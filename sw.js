// 앱 설치를 위한 최소 파일. 사진을 따로 저장해 두지 않아 항상 최신 내용이 보입니다.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request));
});
