/* eslint-disable @typescript-eslint/no-var-requires */
/**
 * Headless server engine bundle (see docs/DEVELOPMENT.md and docs/PROTOCOL.md).
 *
 * Bundles the ORIGINAL game engine + Netscript + all game modules for Node
 * (target: node). Differences from webpack.config.js (client build):
 * - entry is src/headless/index.ts (installs browser shims, boots the engine)
 * - src/db.ts is aliased to src/headless/db.ts (filesystem save, atomic write)
 * - @swc/wasm-web stays external so the engine-host can initialize the pure
 *   WASM SWC module once before loading the bundle (no native .node addon,
 *   cross-platform release folder)
 * - output goes to <repo>/dist/dev/engine/server.js (client build is untouched)
 *
 * Usage: from source/ run
 *   node node_modules/webpack/bin/webpack.js --config webpack.server.config.js
 * or use tools/build-server.sh at the project root (gateway source lives in
 * source/src/gateway/).
 */
const path = require("path");
const webpack = require("webpack");

const isDevelopment = process.env.NODE_ENV === "development";
const isReleaseBuild = process.env.BITBURNER_RELEASE_BUILD === "1";
const outputDir = process.env.BITBURNER_ENGINE_OUT_DIR
  ? path.resolve(process.env.BITBURNER_ENGINE_OUT_DIR)
  : path.resolve(__dirname, "..", "dist", "dev", "engine");
// Development: the bundle lives outside source/, so a bare "@swc/wasm-web"
// require would not find source/node_modules. Point the external at that
// package relatively. Release: the bundle sits next to the release
// node_modules, so a bare package name resolves from there.
const swcWasmExternal = isReleaseBuild
  ? "commonjs @swc/wasm-web"
  : `commonjs ${path.relative(outputDir, require.resolve("@swc/wasm-web"))}`;

let commitHash = "DEV";
try {
  commitHash = require("child_process").execSync("git rev-parse --short HEAD", { cwd: __dirname }).toString().trim();
} catch (error) {
  // Not a git checkout (e.g. exported source tree); keep the fallback.
}

/** @type {import("webpack").Configuration} */
module.exports = {
  mode: isDevelopment ? "development" : "production",
  target: "node",
  entry: "./src/headless/index.ts",
  output: {
    path: outputDir,
    filename: "server.js",
    library: { type: "commonjs2" },
    globalObject: "globalThis",
    devtoolModuleFilenameTemplate: "../[resource-path]",
  },
  devtool: isReleaseBuild ? false : isDevelopment ? "eval-source-map" : "source-map",
  module: {
    rules: [
      {
        test: /\.(js|jsx|ts|tsx)$/,
        exclude: /node_modules/,
        resourceQuery: { not: /raw/ },
        use: {
          loader: "babel-loader",
          options: {
            cacheDirectory: true,
          },
        },
      },
      // Theme screenshots/fonts/etc. are only data on the server: inline them
      // so dist/dev/engine/ contains just the bundle (client dist/ untouched).
      { test: /\.(ttf|woff2|png|jpe?g|gif|jp2|webp|svg|mp3)$/, type: "asset/inline" },
      // Documentation markdown is imported with a ?raw query (client parity).
      { resourceQuery: /raw/, type: "asset/source" },
    ],
  },
  resolve: {
    extensions: [".tsx", ".ts", ".js", ".jsx"],
    alias: {
      "@player": path.resolve(__dirname, "src/Player"),
      "@enums": path.resolve(__dirname, "src/Enums"),
      "@nsdefs": path.resolve(__dirname, "src/ScriptEditor/NetscriptDefinitions.d.ts"),
      // Server save module replaces the IndexedDB implementation.
      [path.resolve(__dirname, "src/db.ts")]: path.resolve(__dirname, "src/headless/db.ts"),
      // The mirror client (browser hydration) must stay out of the engine
      // bundle: its import graph breaks the Settings/Theme init order, and
      // the engine process is the authority anyway. See mirror-server-stub.ts.
      [path.resolve(__dirname, "src/mirror/client.ts")]: path.resolve(__dirname, "src/headless/mirror-server-stub.ts"),
    },
    fallback: { crypto: false },
  },
  optimization: {
    minimize: false, // readable stack traces beat bundle size for the server
    splitChunks: false,
    concatenateModules: false,
  },
  performance: { hints: false },
  // Serve "@swc/wasm-web" imports from the external pure-WASM package at
  // runtime; engine-host.mjs initializes it before requiring the bundle.
  externals: { "@swc/wasm-web": swcWasmExternal },
  plugins: [
    new webpack.DefinePlugin({
      "process.env.NODE_ENV": isDevelopment ? '"development"' : '"production"',
      __COMMIT_HASH__: JSON.stringify(commitHash || "DEV"),
    }),
  ],
  ignoreWarnings: [
    {
      module: /@babel\/standalone/,
      message: /Critical dependency: the request of a dependency is an expression/,
    },
  ],
  stats: {
    builtAt: true,
    children: false,
    chunks: false,
    chunkModules: false,
    colors: true,
    entrypoints: false,
    warnings: true,
    errors: true,
    errorDetails: true,
  },
};
