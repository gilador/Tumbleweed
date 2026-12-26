/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  // Playwright specs run with test:e2e
  testPathIgnorePatterns: ["/node_modules/", "<rootDir>/tests/e2e/"],
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
    // Vite asset imports (?url) have no meaning in Jest
    "\\?url$": "<rootDir>/src/test-stubs/assetUrl.ts",
  },
  transform: {
    "^.+\\.tsx?$": "ts-jest",
  },
};
