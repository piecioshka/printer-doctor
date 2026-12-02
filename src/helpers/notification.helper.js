const { Notification } = require("electron");
const { notifyIconPath } = require("../config");

function notify(settings) {
  try {
    if (Notification.isSupported()) {
      const notifier = new Notification(settings);
      notifier.show();
    } else {
      console.warn("Notification are not supported");
    }
  } catch (err) {
    console.error(err);
  }
}

module.exports = {
  connect() {
    const settings = {
      title: "fake-title",
      body: "fake-body",
      sound: "Hero",
      icon: notifyIconPath,
    };
    notify(settings);
  },
  disconnect() {
    const settings = {
      title: "fake-title",
      body: "fake-body",
      sound: "Ping",
      icon: notifyIconPath,
    };
    notify(settings);
  },
};
