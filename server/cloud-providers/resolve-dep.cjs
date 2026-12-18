'use strict';

const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');

function loadModule(name) {
  try {
    return require(name);
  } catch (err) {
    const fallbacks = [
      path.resolve(__dirname, '../../../area-way-search-v2/node_modules', name),
      path.resolve(__dirname, '../../../officify-continuado/node_modules', name),
    ];

    for (const candidate of fallbacks) {
      if (fs.existsSync(candidate)) {
        return createRequire(path.join(candidate, 'package.json'))(candidate);
      }
    }

    throw err;
  }
}

module.exports = { loadModule };
