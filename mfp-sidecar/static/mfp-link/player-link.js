(function () {
  if (window.__kikoeruMfpLinkInstalled) return;
  window.__kikoeruMfpLinkInstalled = true;

  var heartbeatTimer = null;
  var lastMedia = null;
  var lastHash = '';
  var lastPlaying = false;

  function getToken() {
    try {
      return localStorage.getItem('jwt-token') || '';
    } catch (err) {
      return '';
    }
  }

  function getMediaSrc(media) {
    var src = media.currentSrc || media.src || '';
    if (!src) {
      var source = media.querySelector && media.querySelector('source[src]');
      src = source ? source.src : '';
    }
    return src || '';
  }

  function decodePart(value) {
    try {
      return decodeURIComponent(value || '');
    } catch (err) {
      return value || '';
    }
  }

  function parseWorkIdFromLocation() {
    var match = /\/(?:work|fullScreenPlayer)\/(\d+)(?:[/?#]|$)/.exec(window.location.pathname || '');
    return match ? match[1] : '';
  }

  function parseMediaHash(media) {
    var src = getMediaSrc(media);
    var patterns = [
      /\/(?:api\/)?media\/(?:stream|download)\/([^?#]+)/,
      /[?&](?:mediaHash|hash|track)=([^&#]+)/
    ];
    for (var i = 0; i < patterns.length; i += 1) {
      var match = patterns[i].exec(src);
      if (match) return decodePart(match[1]);
    }
    return '';
  }

  function textFrom(selector) {
    var node = document.querySelector(selector);
    return node ? (node.textContent || '').trim() : '';
  }

  function guessTitle(media) {
    var aria = media.getAttribute('aria-label') || media.getAttribute('title') || '';
    if (aria) return aria;

    var nearby = '';
    var current = media;
    for (var i = 0; i < 4 && current; i += 1) {
      nearby = (current.getAttribute && (current.getAttribute('aria-label') || current.getAttribute('title'))) || '';
      if (nearby) return nearby;
      current = current.parentElement;
    }

    return textFrom('.q-media-player__title')
      || textFrom('.media-title')
      || textFrom('[class*="title"]')
      || document.title
      || '';
  }

  function postEvent(type, media) {
    media = media || lastMedia || findMedia();
    if (!media) return;
    var mediaHash = parseMediaHash(media);
    var mediaSrc = getMediaSrc(media);
    var workId = parseWorkIdFromLocation();
    if (!mediaHash && !mediaSrc && !workId) return;
    if (!mediaHash) mediaHash = mediaSrc || (workId ? ('work/' + workId) : '');
    lastHash = mediaHash;
    var token = getToken();
    var payload = {
      type: type,
      workId: workId,
      pagePath: window.location.pathname || '',
      pageUrl: window.location.href || '',
      mediaHash: mediaHash,
      mediaTitle: guessTitle(media),
      mediaStreamUrl: mediaSrc,
      currentSrc: media.currentSrc || '',
      src: media.src || '',
      currentTime: Number(media.currentTime || 0),
      duration: Number(media.duration || 0),
      playbackRate: Number(media.playbackRate || 1),
      paused: !!media.paused
    };
    fetch('/api/mfp-link/player-event' + (token ? '?token=' + encodeURIComponent(token) : ''), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      credentials: 'same-origin'
    }).catch(function () {});
  }

  function startHeartbeat(media) {
    lastMedia = media || lastMedia;
    if (heartbeatTimer) return;
    heartbeatTimer = setInterval(function () {
      postEvent('heartbeat', lastMedia);
    }, 100);
  }

  function stopHeartbeat() {
    if (!heartbeatTimer) return;
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }

  function hasIdentifiableMedia(media) {
    return !!(parseMediaHash(media) || getMediaSrc(media) || parseWorkIdFromLocation());
  }

  function bindMedia(media) {
    if (!media || media.__kikoeruMfpLinkBound) return;
    media.__kikoeruMfpLinkBound = true;
    media.addEventListener('loadedmetadata', function () { postEvent('loaded', media); });
    media.addEventListener('canplay', function () { postEvent('loaded', media); });
    media.addEventListener('play', function () { lastPlaying = true; postEvent('play', media); startHeartbeat(media); });
    media.addEventListener('playing', function () { lastPlaying = true; postEvent('play', media); startHeartbeat(media); });
    media.addEventListener('pause', function () { lastPlaying = false; postEvent('pause', media); stopHeartbeat(); });
    media.addEventListener('ended', function () { lastPlaying = false; postEvent('ended', media); stopHeartbeat(); });
    media.addEventListener('seeked', function () { postEvent('seeked', media); });
    if (!media.paused && hasIdentifiableMedia(media)) {
      lastPlaying = true;
      postEvent('play', media);
      startHeartbeat(media);
    }
  }

  function findMedia() {
    var mediaList = Array.prototype.slice.call(document.querySelectorAll('video,audio'));
    var active = mediaList.find(function (media) { return !media.paused && hasIdentifiableMedia(media); });
    return active || mediaList.find(hasIdentifiableMedia) || null;
  }

  function scan() {
    Array.prototype.forEach.call(document.querySelectorAll('video,audio'), bindMedia);
    var media = findMedia();
    if (media && media !== lastMedia) {
      lastMedia = media;
      postEvent(media.paused ? 'loaded' : 'play', media);
      if (!media.paused) startHeartbeat(media);
    }
  }

  setInterval(scan, 1000);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan);
  else scan();

  window.addEventListener('pagehide', function () {
    if (lastHash && lastPlaying) postEvent('pagehide', lastMedia);
    stopHeartbeat();
  });
})();