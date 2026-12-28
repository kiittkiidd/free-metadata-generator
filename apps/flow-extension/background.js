// Keep service worker stateless: MV3 suspends idle workers between clicks.

if (chrome.sidePanel?.setPanelBehavior) {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {
    // Fallback handled by action.onClicked on Chromium builds without setPanelBehavior.
  });
}

function openFallbackWindow() {
  chrome.windows.create({
    url: chrome.runtime.getURL('sidepanel.html'),
    type: 'popup',
    width: 390,
    height: 700,
  });
}

chrome.action.onClicked.addListener(async (tab) => {
  try {
    if (chrome.sidePanel?.open && tab?.windowId !== undefined) {
      await chrome.sidePanel.open({ windowId: tab.windowId });
      return;
    }
  } catch {
    // Fall back to a popup window if the host browser rejects sidePanel.open.
  }

  openFallbackWindow();
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'FLOW_OPEN_PANEL_WINDOW') {
    openFallbackWindow();
    sendResponse({ ok: true });
  }
  return false;
});
