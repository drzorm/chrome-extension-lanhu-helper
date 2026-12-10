const fs = require('node:fs');

// Test-only resolver for Playwright's installed Chromium. No system-browser
// search, manual override, downloads or connection to a user browser session.
// The fixed capture tool still receives this executable explicitly.
const findValidationChrome = ({
  isFile = file => {
    try { return fs.statSync(file).isFile(); } catch { return false; }
  },
  playwrightExecutable = () => require('@playwright/test').chromium.executablePath(),
} = {}) => {
  try {
    const executable = playwrightExecutable();
    if (executable && isFile(executable)) return executable;
  } catch {
    // Playwright's Chromium may not be installed. Never install it here.
  }
  return null;
};

module.exports = { findValidationChrome };
