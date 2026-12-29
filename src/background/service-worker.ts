import { QUEUE_ALARM_NAME } from '../shared/constants';
import { backgroundController, openDashboard } from './message-handler';

/**
 * Manifest V3 service worker entry point.
 *
 * Listeners are registered synchronously at the top level so Chrome can wake
 * the worker for any event. All durable state lives in chrome.storage.local;
 * nothing in memory is required to recover after a worker or browser restart.
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  void backgroundController.handleMessage(message, sender).then(sendResponse);
  return true;
});

chrome.runtime.onInstalled.addListener(() => {
  void backgroundController.bootstrap();
});

chrome.runtime.onStartup.addListener(() => {
  void backgroundController.bootstrap();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === QUEUE_ALARM_NAME) {
    void backgroundController.wake();
  }
});

chrome.notifications.onClicked.addListener((notificationId) => {
  if (!notificationId.startsWith('sl-')) return;
  void chrome.notifications.clear(notificationId);
  void openDashboard('activity');
});

// Cold-start recovery: reset jobs interrupted mid-flight, resume due work and
// re-arm the alarm that a terminated worker could not schedule.
void backgroundController.bootstrap();
