const { defineConfig } = require('@vue/cli-service');
const { resolve } = require('node:path');
const { createAiProxy } = require('./server/ai-proxy.ts');
const { loadEnvironment, sdkRoot } = require('./server/environment.mjs');

loadEnvironment();
const proxy = createAiProxy(sdkRoot());
const generated = resolve('.sample-browser');
module.exports = defineConfig({
  publicPath: './',
  runtimeCompiler: true,
  configureWebpack: {
    resolve: {
      alias: {
        '@sample-browser/source$': resolve(generated, 'source.js'),
        '@sample-browser/license$': resolve(generated, 'license.ts'),
        '@syncfusion/ai-core/ui$': resolve(generated, 'ai-core-ui.js'),
        '@syncfusion/ai-core/router$': resolve(generated, 'ai-core-router.js'),
        ...Object.fromEntries(['ai-core', 'ai-contract', 'ai-diagnostics', 'ai-governance'].map((name) =>
          [`@syncfusion/${name}$`, resolve(generated, name + '.js')]))
      }
    }
  },
  devServer: {
    host: '127.0.0.1',
    setupMiddlewares(middlewares) {
      middlewares.unshift({ name: 'ai-proxy', middleware: proxy });
      return middlewares;
    }
  }
});
