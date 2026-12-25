module.exports = {
  roots: ["<rootDir>/src/", "<rootDir>/test/"],
  moduleFileExtensions: ["ts", "tsx", "js", "jsx"],
  transform: {
    "^.+\\.(js|jsx|ts|tsx|cjs|mjs)$": "<rootDir>/test/jest/config/babelTransform.js",
  },
  transformIgnorePatterns: ["node_modules/(?!react-markdown)/"],
  testPathIgnorePatterns: [".cypress", "node_modules", "dist"],
  testEnvironment: "./FixJSDOMEnvironment.ts",
  setupFiles: ["./jest.polyfills.js"],
  moduleNameMapper: {
    "\\.(jpg|jpeg|png|gif|eot|otf|webp|svg|ttf|woff|woff2|mp4|webm|wav|mp3|m4a|aac|oga)$":
      "<rootDir>/test/__mocks__/fileMock.js",
    "\\.(css|less)$": "<rootDir>/test/__mocks__/NullMock.js",
    ".*?raw$": "<rootDir>/test/__mocks__/fileMock.js",
    "@player": "<rootDir>/src/Player",
    "@enums": "<rootDir>/src/Enums",
    "@nsdefs": "<rootDir>/src/ScriptEditor/NetscriptDefinitions.d.ts",
    "^monaco-editor$": "<rootDir>/test/__mocks__/NullMock.js",
    "^monaco-vim$": "<rootDir>/test/__mocks__/NullMock.js",
    "/utils/Protections$": "<rootDir>/test/__mocks__/NullMock.js",
    // Jest keeps using native @swc/core for test speed; the release engine
    // bundle uses the pure-WASM @swc/wasm-web so it works cross-platform.
    "@swc/wasm-web": "@swc/core",
  },
  restoreMocks: true,
  // 每个 worker 是独立进程，约 500MB。多个会话同时跑测试时曾耗尽内存，故限制并发。
  maxWorkers: 4,
};
