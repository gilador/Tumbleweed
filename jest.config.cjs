/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
    // Vite asset imports (?url) have no meaning in Jest
    "\\?url$": "<rootDir>/src/test-stubs/assetUrl.ts",
  },
  transform: {
    "^.+\\.tsx?$": "ts-jest",
  },
};
