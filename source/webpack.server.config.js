/* eslint-disable @typescript-eslint/no-var-requires */
/**
 * Phase-0 headless server bundle (DESIGN.md sections 4 and 11).
 *
 * Bundles the ORIGINAL game engine + Netscript + all game modules for Node
 * (target: node). Differences from webpack.config.js (client build):
 * - entry is src/headless/index.ts (installs browser shims, boots the engine)
 * - src/db.ts is aliased to src/headless/db.ts (filesystem save, atomic write)
 * - @swc/wasm-web is aliased to @swc/core (native transformSync, no wasm init)
 * - output goes to <repo>/build/server/server.js (client build is untouched)
 *
 * Usage: from source/ run
 *   node node_modules/webpack/bin/webpack.js --config webpack.server.config.js
 * or use source/tools/build-server.sh at the project root.
 */
const path = require("path");
const webpack = require("webpack");

const isDevelopment = process.env.NODE_ENV === "development";
const outputDir = path.resolve(__dirname, "..", "build", "server");
// The bundle lives outside source/, so a bare "@swc/core" require would not
// find source/node_modules. Point the external at that package relatively.
const swcCoreExternal = `commonjs ${path.relative(outputDir, require.resolve("@swc/core"))}`;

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
  devtool: isDevelopment ? "eval-source-map" : "source-map",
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
      // so build/server/ contains just the bundle (client dist/ untouched).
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
  // Native SWC: serve "@swc/wasm-web" imports from the native @swc/core
  // package at runtime (transformSync works in Node without initSwc()).
  externals: { "@swc/wasm-web": swcCoreExternal },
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
