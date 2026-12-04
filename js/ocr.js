/* 随手账 · ocr.js
 * 本地截图识别：tesseract.js（已随仓库放在 vendor/tesseract，离线可用）。
 * 只做一件事——从支付截图里把「金额」和「收款方」找出来，其余交给 core.pickAmount。
 */
(function () {
  'use strict';

  var BASE = './vendor/tesseract/';
  var scriptPromise = null;
  var worker = null;
  var creating = null;

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('无法加载 ' + src)); };
      document.head.appendChild(s);
    });
  }

  function loadLib() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (scriptPromise) return scriptPromise;
    scriptPromise = loadScript(BASE + 'tesseract.min.js').then(function () {
      if (!window.Tesseract) throw new Error('OCR 组件初始化失败');
      return window.Tesseract;
    });
    return scriptPromise;
  }

  function getWorker(onProgress) {
    if (worker) return Promise.resolve(worker);
    if (creating) return creating;
    creating = loadLib().then(function (Tess) {
      var oem = (Tess.OEM && Tess.OEM.LSTM_ONLY !== undefined) ? Tess.OEM.LSTM_ONLY : 1;
      return Tess.createWorker('chi_sim+eng', oem, {
        workerPath: BASE + 'worker.min.js',
        corePath: BASE,
        langPath: BASE + 'lang',
        gzip: true,
        cacheMethod: 'write',
        logger: function (m) {
          if (!onProgress || !m) return;
          var status = String(m.status || '');
          var p = 0;
          if (status.indexOf('recognizing') !== -1) p = 0.45 + (m.progress || 0) * 0.55;
          else if (status.indexOf('loading language') !== -1) p = (m.progress || 0) * 0.45;
          else if (status.indexOf('initializing') !== -1) p = 0.2;
          if (p > 0) onProgress(Math.min(0.99, p));
        }
      });
    }).then(function (w) {
      worker = w;
      creating = null;
      return w;
    }, function (e) {
      creating = null;
      throw e;
    });
    return creating;
  }

  function normWords(data) {
    var out = [];
    function push(w) {
      var t = String(w.text || '').trim();
      if (!t) return;
      var b = w.bbox || {};
      if (typeof b.x0 !== 'number') return;
      out.push({ text: t, x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, conf: w.confidence });
    }
    if (data && Array.isArray(data.words) && data.words.length) {
      data.words.forEach(push);
      return out;
    }
    ((data && data.blocks) || []).forEach(function (b) {
      (b.paragraphs || []).forEach(function (p) {
        (p.lines || []).forEach(function (l) {
          (l.words || []).forEach(push);
        });
      });
    });
    return out;
  }

  function recognize(file, onProgress) {
    return getWorker(onProgress).then(function (w) {
      if (onProgress) onProgress(0.45);
      return w.recognize(file);
    }).then(function (res) {
      var data = res && res.data ? res.data : res;
      var text = String((data && data.text) || '');
      var words = normWords(data);
      var C = window.LedgerCore;
      var picked = { amount: 0, merchant: '' };
      if (words.length) {
        picked = C.pickAmount(words);
      }
      if (!picked.amount) {
        var fallback = C.pickAmountFromText(text);
        if (fallback && fallback.amount) picked.amount = fallback.amount;
      }
      // OCR 会把中文识别成「收 款 方 美 团」，去掉字间空格再判断
      var compact = text.replace(/\s+/g, '');
      return {
        amount: picked.amount || 0,
        merchant: picked.merchant || '',
        text: text,
        compactText: compact,
        words: words,
        lines: picked.lines || [],
        confidence: (data && data.confidence) || 0
      };
    });
  }

  var api = {
    available: false,
    recognize: recognize,
    warmup: function () { return getWorker().then(function () { return true; }); },
    probe: function () {
      if (!window.fetch) return Promise.resolve(false);
      return fetch(BASE + 'tesseract.min.js', { method: 'HEAD' })
        .then(function (r) {
          if (!r.ok) throw new Error('missing');
          api.available = true;
          try { document.dispatchEvent(new CustomEvent('ocr-ready')); } catch (e) { /* ignore */ }
          return true;
        })
        .catch(function () { api.available = false; return false; });
    }
  };

  window.OcrEngine = api;
  api.probe();
})();
