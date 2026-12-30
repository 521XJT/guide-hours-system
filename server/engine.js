/* 在服务端复用前端的工具/规则/演示数据/Excel 导出代码
   —— 保证「同一份规则引擎」同时驱动前端展示与后端核算，口径不可能不一致。 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const JS_DIR = path.join(__dirname, '..', 'js');
const FILES = ['util.js', 'xlsx.js', 'rules.js', 'seed.js', 'ai-core.js'];

function createEngine() {
  const sandbox = {
    console,
    TextEncoder,
    TextDecoder,
    Blob,
    URL,
    setTimeout,
    clearTimeout,
    Math,
    Date,
    JSON,
    Promise,
    encodeURIComponent,
    decodeURIComponent
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  FILES.forEach(function (f) {
    const code = fs.readFileSync(path.join(JS_DIR, f), 'utf8');
    vm.runInContext(code, sandbox, { filename: f });
  });
  return sandbox.GHS;
}

module.exports = { createEngine, JS_DIR };
module.exports.G = createEngine();