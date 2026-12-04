// Makes require('electron') return the fake in tests/mocks, even when the real electron package is installed.
'use strict';
const Module = require('module');
const path = require('path');
const mock = path.join(__dirname, 'node_modules', 'electron', 'index.js');
const original = Module._load;
Module._load = function patched(request, ...rest) {
  if (request === 'electron') return original.call(this, mock, ...rest);
  return original.call(this, request, ...rest);
};
