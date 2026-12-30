/* 通用 UI 组件：提示、弹窗、确认框、照片上传、灯箱、表格、统计卡 */
(function (global) {
  'use strict';
  var G = global.GHS = global.GHS || {};
  var U = G.Util;
  var esc = U.esc;

  var UI = {
    /* ---------------- 轻提示 ---------------- */
    toast: function (msg, type) {
      var root = document.getElementById('toast-root');
      var el = document.createElement('div');
      el.className = 'toast ' + (type || '');
      el.textContent = msg;
      root.appendChild(el);
      setTimeout(function () {
        el.style.transition = 'opacity .25s, transform .25s';
        el.style.opacity = '0';
        el.style.transform = 'translateY(-8px)';
        setTimeout(function () { el.remove(); }, 260);
      }, 2400);
    },

    /* ---------------- 弹窗 ---------------- */
    modal: function (opts) {
      var o = opts || {};
      UI.closeModal();
      var root = document.getElementById('modal-root');
      var mask = document.createElement('div');
      mask.className = 'modal-mask';
      mask.innerHTML = '<div class="modal ' + (o.size || '') + '" role="dialog" aria-modal="true">'
        + '<div class="modal-head"><h3>' + esc(o.title || '') + '</h3>'
        + (o.closable === false ? '' : '<button class="x" data-mclose type="button" aria-label="关闭">×</button>')
        + '</div>'
        + '<div class="modal-body">' + (o.body || '') + '</div>'
        + (o.footer === null ? '' : '<div class="modal-foot">' + (o.footer || '<button class="btn" data-mclose type="button">关闭</button>') + '</div>')
        + '</div>';
      root.appendChild(mask);
      document.body.style.overflow = 'hidden';
      mask.addEventListener('click', function (e) {
        if (e.target === mask && o.maskClosable !== false) UI.closeModal();
        if (e.target.closest && e.target.closest('[data-mclose]')) UI.closeModal();
      });
      if (o.onMount) o.onMount(mask.querySelector('.modal'));
      var first = mask.querySelector('input, select, textarea');
      if (first && o.focus !== false) setTimeout(function () { first.focus(); }, 60);
      return mask;
    },

    closeModal: function () {
      var root = document.getElementById('modal-root');
      if (root) root.innerHTML = '';
      document.body.style.overflow = '';
    },

    confirm: function (opts) {
      var o = typeof opts === 'string' ? { body: opts } : (opts || {});
      return new Promise(function (resolve) {
        var done = false;
        UI.modal({
          title: o.title || '请确认',
          size: 'narrow',
          body: '<div class="small">' + (o.html || esc(o.body || '')) + '</div>',
          footer: '<button class="btn" data-act="no" type="button">' + esc(o.cancelText || '取消') + '</button>'
            + '<button class="btn ' + (o.danger ? 'danger' : 'primary') + '" data-act="yes" type="button">' + esc(o.okText || '确定') + '</button>',
          onMount: function (m) {
            m.querySelector('[data-act=no]').onclick = function () { done = true; UI.closeModal(); resolve(false); };
            m.querySelector('[data-act=yes]').onclick = function () { done = true; UI.closeModal(); resolve(true); };
          }
        });
        var obs = new MutationObserver(function () {
          if (!document.getElementById('modal-root').childElementCount && !done) { resolve(false); obs.disconnect(); }
        });
        obs.observe(document.getElementById('modal-root'), { childList: true });
      });
    },

    /* 文本输入弹窗 */
    prompt: function (opts) {
      var o = opts || {};
      return new Promise(function (resolve) {
        UI.modal({
          title: o.title || '请输入',
          size: o.size || '',
          body: '<div class="field"><label>' + esc(o.label || '') + '</label>'
            + (o.textarea
              ? '<textarea id="pmt" rows="' + (o.rows || 4) + '" placeholder="' + esc(o.placeholder || '') + '">' + esc(o.value || '') + '</textarea>'
              : '<input type="text" id="pmt" value="' + esc(o.value || '') + '" placeholder="' + esc(o.placeholder || '') + '">')
            + (o.hint ? '<div class="hint">' + esc(o.hint) + '</div>' : '')
            + '<div class="err" id="pmt-err" style="display:none"></div></div>',
          footer: '<button class="btn" data-act="no" type="button">取消</button>'
            + '<button class="btn primary" data-act="yes" type="button">' + esc(o.okText || '确定') + '</button>',
          onMount: function (m) {
            var input = m.querySelector('#pmt');
            var err = m.querySelector('#pmt-err');
            m.querySelector('[data-act=no]').onclick = function () { UI.closeModal(); resolve(null); };
            m.querySelector('[data-act=yes]').onclick = function () {
              var v = input.value.trim();
              if (o.required !== false && !v) {
                err.textContent = o.requireMsg || '此项为必填'; err.style.display = 'block'; return;
              }
              UI.closeModal(); resolve(v);
            };
            if (o.textarea) {
              input.addEventListener('keydown', function (e) {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) m.querySelector('[data-act=yes]').click();
              });
            } else {
              input.addEventListener('keydown', function (e) { if (e.key === 'Enter') m.querySelector('[data-act=yes]').click(); });
            }
          }
        });
      });
    },

    /* ---------------- 灯箱 ---------------- */
    lightbox: function (items, index) {
      if (!items || !items.length) return;
      var i = Math.max(0, Math.min(index || 0, items.length - 1));
      var box = document.createElement('div');
      box.className = 'lightbox';
      function paint() {
        var it = items[i];
        box.innerHTML = '<button class="close" type="button" aria-label="关闭">×</button>'
          + (items.length > 1 ? '<button class="nav prev" type="button">‹</button><button class="nav next" type="button">›</button>' : '')
          + '<div><img src="' + it.url + '" alt="' + esc(it.caption || '佐证材料') + '">'
          + '<div class="cap">' + esc(it.caption || '') + (items.length > 1 ? '　(' + (i + 1) + '/' + items.length + ')' : '') + '</div></div>';
      }
      paint();
      document.body.appendChild(box);
      box.addEventListener('click', function (e) {
        if (e.target === box || e.target.classList.contains('close')) box.remove();
        else if (e.target.classList.contains('prev')) { i = (i - 1 + items.length) % items.length; paint(); }
        else if (e.target.classList.contains('next')) { i = (i + 1) % items.length; paint(); }
      });
      document.addEventListener('keydown', function onKey(e) {
        if (!document.body.contains(box)) { document.removeEventListener('keydown', onKey); return; }
        if (e.key === 'Escape') box.remove();
        if (e.key === 'ArrowLeft' && items.length > 1) { i = (i - 1 + items.length) % items.length; paint(); }
        if (e.key === 'ArrowRight' && items.length > 1) { i = (i + 1) % items.length; paint(); }
      });
    },

    bindLightbox: function () {
      document.addEventListener('click', function (e) {
        var t = e.target.closest ? e.target.closest('[data-img]') : null;
        if (!t) return;
        var groupSel = t.getAttribute('data-img-group') || '';
        var scope = groupSel ? document.querySelector(groupSel) : (t.closest('[data-img-scope]') || document);
        var nodes = Array.prototype.slice.call((scope || document).querySelectorAll('[data-img]'));
        if (nodes.indexOf(t) < 0) nodes = [t];
        var items = nodes.map(function (n) {
          return { url: n.getAttribute('data-img'), caption: n.getAttribute('data-img-caption') || '' };
        });
        UI.lightbox(items, nodes.indexOf(t));
      });
    },

    /* ---------------- 照片字段（上传 / 预览 / 删除） ---------------- */
    photoField: function (mount, opts) {
      var o = opts || {};
      var max = o.max || 4;
      var ids = (o.initial || []).map(function (p) { return { id: p.id, kind: p.kind || o.kind, name: p.name || '' }; });
      mount.classList.add('uploader');

      function paint() {
        mount.innerHTML = '<div class="row" style="justify-content:space-between">'
          + '<label style="font-size:12.5px;color:var(--ink-2);font-weight:500">' + esc(o.label || '上传照片')
          + (o.required ? '<span class="req">*</span>' : '') + '</label>'
          + '<span class="muted">' + ids.length + '/' + max + (o.hint ? ' · ' + esc(o.hint) : '') + '</span></div>'
          + '<div class="up-grid">'
          + ids.map(function (p, i) {
            var url = G.Images.url(p.id) || '';
            return '<div class="up-item" data-img="' + esc(url) + '" data-img-caption="' + esc(o.label || '') + '">'
              + '<img src="' + esc(url) + '" alt="">'
              + '<button class="del" data-del="' + i + '" type="button" title="删除">×</button>'
              + '<div class="kind">' + esc(p.name || o.label || '') + '</div></div>';
          }).join('')
          + (ids.length < max ? '<button class="up-add" data-add type="button"><span class="plus">＋</span><span>上传照片</span></button>' : '')
          + '</div>'
          + '<input type="file" accept="image/*" multiple hidden>';
        var input = mount.querySelector('input[type=file]');
        var addBtn = mount.querySelector('[data-add]');
        if (addBtn) addBtn.onclick = function () { input.click(); };
        input.onchange = function () { add(Array.prototype.slice.call(input.files || [])); input.value = ''; };
        U.qsa('[data-del]', mount).forEach(function (btn) {
          btn.onclick = function (e) {
            e.stopPropagation();
            var idx = Number(btn.getAttribute('data-del'));
            var removed = ids.splice(idx, 1)[0];
            if (removed && o.deleteBlob !== false && !removed.shared) G.Images.remove(removed.id);
            paint();
            if (o.onChange) o.onChange(ids.slice());
          };
        });
        if (o.dropzone !== false) {
          mount.ondragover = function (e) { e.preventDefault(); };
          mount.ondrop = function (e) {
            e.preventDefault();
            var files = Array.prototype.slice.call((e.dataTransfer && e.dataTransfer.files) || []);
            add(files.filter(function (f) { return /^image\//.test(f.type); }));
          };
        }
      }

      function add(files) {
        if (!files.length) return;
        var room = max - ids.length;
        var take = files.slice(0, room);
        if (files.length > room) UI.toast('最多上传 ' + max + ' 张，已忽略多余文件', 'warn');
        Promise.all(take.map(function (f) {
          return G.Images.fromFile(f, { kind: o.kind, maxSide: o.maxSide || 1280, quality: 0.72 })
            .then(function (id) { return { id: id, kind: o.kind, name: o.name || (o.label || '照片') }; });
        })).then(function (list) {
          ids = ids.concat(list);
          paint();
          if (o.onChange) o.onChange(ids.slice());
        }).catch(function (err) {
          UI.toast('照片处理失败：' + err.message, 'err');
        });
      }

      paint();
      return {
        get: function () { return ids.slice(); },
        set: function (list) { ids = (list || []).slice(); paint(); },
        clear: function () { ids = []; paint(); }
      };
    },

    /* 只读缩略图 */
    thumbs: function (photos, opts) {
      var o = opts || {};
      var list = (photos || []).filter(function (p) { return G.Images.has(p.id); });
      if (!list.length) return '<span class="thumb-empty">无</span>';
      var shown = o.max ? list.slice(0, o.max) : list;
      return shown.map(function (p) {
        return '<img class="thumb" data-img="' + esc(G.Images.url(p.id)) + '" data-img-caption="' + esc(p.name || '佐证材料') + '" src="' + esc(G.Images.url(p.id)) + '" alt="' + esc(p.name || '') + '">';
      }).join('') + (o.max && list.length > o.max ? '<span class="thumb-empty">+' + (list.length - o.max) + '</span>' : '');
    },

    /* ---------------- 小组件 ---------------- */
    statusBadge: function (record) {
      if (!record) return '';
      if (record.violation) return '<span class="badge redsolid">违规·已取消</span>';
      var map = {
        active: ['blue', '值班中'],
        pending: ['amber', '待审核'],
        approved: ['green', '已通过'],
        rejected: ['red', '已驳回'],
        incomplete: ['red', '材料不全']
      };
      var h = map[record.status] || ['gray', record.status || '—'];
      return '<span class="badge ' + h[0] + '">' + h[1] + '</span>';
    },

    stat: function (o) {
      var tag = o.href ? 'a' : 'div';
      return '<' + tag + ' class="stat ' + (o.tone || '') + (o.href ? ' clickable' : '') + '"'
        + (o.href ? ' href="' + esc(o.href) + '"' : '')
        + (o.action ? ' data-action="' + esc(o.action) + '"' : '')
        + (o.id ? ' id="' + esc(o.id) + '"' : '') + '>'
        + '<div class="label">' + esc(o.label) + '</div>'
        + '<div class="value">' + (o.raw ? o.value : esc(o.value)) + (o.unit ? '<small>' + esc(o.unit) + '</small>' : '') + '</div>'
        + (o.foot ? '<div class="foot">' + o.foot + '</div>' : '')
        + (o.icon ? '<div class="ico">' + o.icon + '</div>' : '')
        + '</' + tag + '>';
    },

    progress: function (ratio, tone) {
      var p = Math.max(0, Math.min(1, ratio || 0));
      return '<div class="progress ' + (tone || '') + '"><i style="width:' + (p * 100).toFixed(1) + '%"></i></div>';
    },

    empty: function (icon, title, desc) {
      return '<div class="empty"><div class="ico">' + icon + '</div><b>' + esc(title || '暂无数据') + '</b>'
        + (desc ? '<div class="small">' + esc(desc) + '</div>' : '') + '</div>';
    },

    /* cols: [{label, cls, width, render(row)|key}] */
    table: function (cols, rows, opts) {
      var o = opts || {};
      if (!rows || !rows.length) return UI.empty(o.emptyIcon || '📭', o.emptyText || '暂无记录', o.emptyDesc || '');
      return '<div class="table-wrap"><table class="tbl' + (o.cls ? ' ' + o.cls : '') + '">'
        + '<thead><tr>' + cols.map(function (c) {
          return '<th' + (c.cls ? ' class="' + c.cls + '"' : '') + (c.width ? ' style="width:' + c.width + '"' : '') + '>' + c.label + '</th>';
        }).join('') + '</tr></thead>'
        + '<tbody>' + rows.map(function (row, i) {
          return '<tr' + (o.rowClass ? ' class="' + o.rowClass(row, i) + '"' : '') + (o.rowAttr ? ' ' + o.rowAttr(row, i) : '') + '>'
            + cols.map(function (c) {
              var v = c.render ? c.render(row, i) : esc(row[c.key]);
              return '<td' + (c.cls ? ' class="' + c.cls + '"' : '') + '>' + v + '</td>';
            }).join('') + '</tr>';
        }).join('') + '</tbody></table></div>';
    },

    options: function (list, value) {
      return (list || []).map(function (x) {
        var val = x.value === undefined ? x : x.value;
        var label = x.label === undefined ? x : x.label;
        return '<option value="' + esc(val) + '"' + (String(val) === String(value) ? ' selected' : '') + '>' + esc(label) + '</option>';
      }).join('');
    },

    /* 复杂逻辑提示条 */
    notice: function (tone, icon, html) {
      return '<div class="notice ' + tone + '"><span class="ico">' + icon + '</span><div>' + html + '</div></div>';
    },

    roleText: function (role) {
      return { guide: '讲解员', admin: '演示管理员', teacher: '指导老师' }[role] || role;
    },

    confirmPasswordOk: function (user, pwd) {
      return !!user && String(user.password || '') === String(pwd || '');
    }
  };

  G.UI = UI;
})(window);
