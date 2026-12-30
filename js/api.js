/* 前端 API 客户端 + 运行模式探测
   模式由「页面来源」决定：
   · 双击 index.html（file://）→ 单机演示模式：数据存在浏览器（localStorage / IndexedDB）
   · 通过后端启动（http://…）  → 服务端模式：鉴权、数据、审核、统计全部走服务端 API */
(function (global) {
  'use strict';
  var G = global.GHS = global.GHS || {};
  var TOKEN_KEY = 'ghs.token.v4';

  var Api = {
    mode: 'local',              // local | server
    token: null,
    onUnauthorized: null,

    /* 探测后端是否可用：只有真正拿得到 /api/health 才进入服务端模式 */
    detect: function () {
      return new Promise(function (resolve) {
        if (location.protocol !== 'http:' && location.protocol !== 'https:') {
          Api.mode = 'local';
          return resolve('local');
        }
        var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 2500);
        fetch('api/health', ctl ? { signal: ctl.signal } : {})
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (j) {
            clearTimeout(timer);
            Api.mode = (j && j.ok && j.mode === 'server') ? 'server' : 'local';
            if (Api.mode === 'server') {
              try { Api.token = localStorage.getItem(TOKEN_KEY) || null; } catch (e) { Api.token = null; }
            }
            resolve(Api.mode);
          })
          .catch(function () {
            clearTimeout(timer);
            Api.mode = 'local';
            resolve('local');
          });
      });
    },

    isServer: function () { return Api.mode === 'server'; },

    setToken: function (t) {
      Api.token = t || null;
      try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch (e) { }
    },

    request: function (method, path, body, opts) {
      var o = opts || {};
      var headers = {};
      if (Api.token) headers['Authorization'] = 'Bearer ' + Api.token;
      var payload;
      if (body !== undefined && body !== null) {
        if (body instanceof Blob || body instanceof ArrayBuffer) {
          payload = body;
          headers['Content-Type'] = o.mime || 'application/octet-stream';
        } else {
          payload = JSON.stringify(body);
          headers['Content-Type'] = 'application/json';
        }
      }
      if (o.headers) Object.keys(o.headers).forEach(function (k) { headers[k] = o.headers[k]; });
      return fetch('api/' + path.replace(/^\/?api\//, '').replace(/^\//, ''), {
        method: method, headers: headers, body: payload
      }).then(function (res) {
        return res.text().then(function (text) {
          var data = null;
          try { data = text ? JSON.parse(text) : null; } catch (e) { data = { raw: text }; }
          if (res.status === 401) {
            Api.setToken(null);
            if (Api.onUnauthorized) Api.onUnauthorized();
          }
          if (!res.ok) {
            var err = new Error((data && data.error) || ('请求失败（HTTP ' + res.status + '）'));
            err.status = res.status;
            err.data = data;
            throw err;
          }
          return data;
        });
      });
    },

    get: function (path) { return Api.request('GET', path); },
    post: function (path, body) { return Api.request('POST', path, body === undefined ? {} : body); },
    patch: function (path, body) { return Api.request('PATCH', path, body === undefined ? {} : body); },
    del: function (path) { return Api.request('DELETE', path); },

    upload: function (blob, kind, mime) {
      return Api.request('POST', 'photos', blob, { mime: mime || blob.type || 'image/jpeg', headers: { 'x-kind': kind || 'proof', 'x-mime': mime || blob.type || 'image/jpeg' } });
    },

    /* 下载型接口（报表）：登录时服务端已下发 HttpOnly Cookie，直接跳转即可鉴权 */
    downloadUrl: function (path) { return 'api/' + path.replace(/^\/?api\//, ''); },

    photoUrl: function (id) { return 'api/photo/' + encodeURIComponent(id); }
  };

  G.Api = Api;
})(window);