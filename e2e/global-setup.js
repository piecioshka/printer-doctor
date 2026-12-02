// Electron downloads its binary on the first `require("electron")`. Doing it
// here, before any test starts, keeps the download out of the test timeout.
module.exports = () => {
  require("electron");
};
