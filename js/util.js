/* 通用工具函数 */
(function (global) {
  'use strict';
  var G = global.GHS = global.GHS || {};
  var seq = 0;
  function pad(n) { return String(n).padStart(2, '0'); }

  var Util = {
    pad: pad,

    uid: function (prefix) {
      seq += 1;
      return (prefix || 'id') + Date.now().toString(36) + seq.toString(36) + Math.random().toString(36).slice(2, 6);
    },

    round: function (n, d) {
      d = (d == null) ? 2 : d;
      var f = Math.pow(10, d);
      return Math.round((Number(n) || 0) * f) / f;
    },

    clamp: function (n, min, max) { return Math.min(max, Math.max(min, Number(n) || 0)); },

    copy: function (o) { return o == null ? o : JSON.parse(JSON.stringify(o)); },

    isNum: function (v) { return v !== '' && v !== null && v !== undefined && !isNaN(Number(v)); },

    num: function (v, def) {
      var n = Number(v);
      return isNaN(n) ? (def === undefined ? 0 : def) : n;
    },

    /* 学时展示：最多两位小数，去掉多余的 0 */
    hours: function (v) {
      var n = Util.round(v, 2);
      return String(n);
    },

    /* 分钟 -> "1小时30分" */
    dur: function (minutes) {
      var m = Math.max(0, Math.round(Number(minutes) || 0));
      var h = Math.floor(m / 60);
      var mm = m % 60;
      if (!h) return mm + '分钟';
      return mm ? (h + '小时' + mm + '分') : (h + '小时');
    },

    esc: function (s) {
      if (s === null || s === undefined) return '';
      return String(s).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    },

    now: function () { return new Date().toISOString(); },

    fmtDate: function (iso) {
      if (!iso) return '—';
      var d = new Date(iso);
      if (isNaN(d)) return '—';
      return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    },

    fmtTime: function (iso) {
      if (!iso) return '—';
      var d = new Date(iso);
      if (isNaN(d)) return '—';
      return pad(d.getHours()) + ':' + pad(d.getMinutes());
    },

    fmtDateTime: function (iso) {
      if (!iso) return '—';
      var d = new Date(iso);
      if (isNaN(d)) return '—';
      return Util.fmtDate(iso) + ' ' + Util.fmtTime(iso);
    },

    /* "刚刚 / 3小时前 / 2天前 / 日期" */
    fromNow: function (iso) {
      if (!iso) return '—';
      var diff = Date.now() - new Date(iso).getTime();
      if (isNaN(diff)) return '—';
      var min = Math.floor(diff / 60000);
      if (min < 1) return '刚刚';
      if (min < 60) return min + '分钟前';
      var h = Math.floor(min / 60);
      if (h < 24) return h + '小时前';
      var d = Math.floor(h / 24);
      if (d < 7) return d + '天前';
      return Util.fmtDate(iso);
    },

    /* datetime-local 输入框的值 */
    toLocalInput: function (date) {
      var d = date ? new Date(date) : new Date();
      if (isNaN(d)) d = new Date();
      return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    },

    toDateInput: function (date) {
      var d = date ? new Date(date) : new Date();
      if (isNaN(d)) d = new Date();
      return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    },

    fromLocalInput: function (v) { return v ? new Date(v).toISOString() : null; },

    dateKey: function (iso) { return Util.fmtDate(iso); },

    minutesBetween: function (a, b) {
      var ms = new Date(b).getTime() - new Date(a).getTime();
      if (isNaN(ms)) return 0;
      return Math.max(0, Math.round(ms / 60000));
    },

    /* 学期工具 */
    semesterLabel: function (code) {
      if (!code) return '—';
      var m = /^(\d{4})-(\d{4})-([12])$/.exec(code);
      if (!m) return code;
      return m[1] + '-' + m[2] + '学年 ' + (m[3] === '1' ? '第一学期' : '第二学期');
    },

    semesterShort: function (code) {
      if (!code) return '—';
      var m = /^(\d{4})-(\d{4})-([12])$/.exec(code);
      return m ? (m[1].slice(2) + '-' + m[2].slice(2) + (m[3] === '1' ? '上' : '下')) : code;
    },

    semesterSortDesc: function (list) {
      return list.slice().sort(function (a, b) {
        var pa = String(a).split('-'), pb = String(b).split('-');
        if (pa[0] !== pb[0]) return Number(pb[0]) - Number(pa[0]);
        return Number(pb[2] || 0) - Number(pa[2] || 0);
      });
    },

    prevSemester: function (code) {
      var m = /^(\d{4})-(\d{4})-([12])$/.exec(code || '');
      if (!m) return null;
      if (m[3] === '2') return m[1] + '-' + m[2] + '-1';
      return (Number(m[1]) - 1) + '-' + m[1] + '-2';
    },

    /* 数组工具 */
    by: function (key, dir) {
      var s = dir === 'asc' ? 1 : -1;
      return function (a, b) {
        var va = a[key], vb = b[key];
        if (typeof va === 'string' || typeof vb === 'string') {
          return String(va == null ? '' : va).localeCompare(String(vb == null ? '' : vb), 'zh') * -s;
        }
        return ((Number(va) || 0) - (Number(vb) || 0)) * s;
      };
    },

    sum: function (arr, fn) {
      return (arr || []).reduce(function (s, x) { return s + (Number(fn ? fn(x) : x) || 0); }, 0);
    },

    uniq: function (arr) {
      var seen = {}, out = [];
      (arr || []).forEach(function (x) { if (!seen[x]) { seen[x] = 1; out.push(x); } });
      return out;
    },

    groupBy: function (arr, fn) {
      var map = {};
      (arr || []).forEach(function (x) {
        var k = fn(x);
        (map[k] = map[k] || []).push(x);
      });
      return map;
    },

    initials: function (name) {
      if (!name) return '?';
      var s = String(name).trim();
      return /[\u4e00-\u9fa5]/.test(s) ? s.slice(-2) : s.slice(0, 2).toUpperCase();
    },

    /* 名次并列：1,1,3 式排名 */
    rankBy: function (list, valueFn, dir) {
      var arr = list.slice().sort(function (a, b) {
        var d = (Number(valueFn(b)) || 0) - (Number(valueFn(a)) || 0);
        return dir === 'asc' ? -d : d;
      });
      var lastVal = null, lastRank = 0;
      arr.forEach(function (item, i) {
        var v = Util.round(Number(valueFn(item)) || 0, 3);
        if (lastVal !== null && v === lastVal) { item.__rank = lastRank; }
        else { item.__rank = i + 1; lastRank = item.__rank; lastVal = v; }
      });
      return arr;
    },

    /* 下载 */
    download: function (filename, blobOrText, mime) {
      var blob = blobOrText;
      if (!(blobOrText instanceof Blob)) blob = new Blob([blobOrText], { type: mime || 'text/plain;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 800);
    },

    csvCell: function (v) {
      if (v === null || v === undefined) return '';
      var s = String(v);
      if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
      return s;
    },

    csvBlob: function (rows) {
      var text = rows.map(function (r) { return r.map(Util.csvCell).join(','); }).join('\r\n');
      return new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8' });
    },

    stamp: function () {
      var d = new Date();
      return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + pad(d.getHours()) + pad(d.getMinutes());
    },

    debounce: function (fn, wait) {
      var t;
      return function () {
        var args = arguments, self = this;
        clearTimeout(t);
        t = setTimeout(function () { fn.apply(self, args); }, wait || 220);
      };
    },

    qs: function (sel, root) { return (root || document).querySelector(sel); },
    qsa: function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); },

    /* 依据 hash 解析简单查询参数：#/ranking?sem=xxx */
    parseHash: function (hash) {
      var raw = String(hash || '').replace(/^#\/?/, '');
      var qi = raw.indexOf('?');
      var path = qi >= 0 ? raw.slice(0, qi) : raw;
      var query = {};
      if (qi >= 0) {
        raw.slice(qi + 1).split('&').forEach(function (kv) {
          if (!kv) return;
          var i = kv.indexOf('=');
          var k = decodeURIComponent(i < 0 ? kv : kv.slice(0, i));
          var v = i < 0 ? '' : decodeURIComponent(kv.slice(i + 1));
          query[k] = v;
        });
      }
      return { path: path || 'dashboard', query: query };
    }
  };

  G.Util = Util;
})(window);