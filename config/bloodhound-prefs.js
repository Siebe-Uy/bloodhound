// Bloodhound default preferences (loaded from Contents/Resources/defaults/pref/).
// Stock Mozilla Firefox Sync (identity.fxaccounts.enabled) is intentionally left
// available and dormant unless the user signs in.

// Bloodhound renders its own #bloodhound-sidebar; disable stock Firefox's
// revamped vertical-tabs sidebar so it does not initialize duplicate UI/listeners.
pref("sidebar.revamp", false);
pref("sidebar.verticalTabs", false);
pref("browser.tabs.closeWindowWithLastTab", false);
pref("bloodhound.sidebar.compactMode", false);
pref("bloodhound.sidebar.collapsedMode", false);
pref("bloodhound.suspender.normalIdleMs", 1800000);
pref("bloodhound.suspender.warnIdleMs", 300000);
pref("bloodhound.suspender.criticalIdleMs", 60000);
pref("bloodhound.suspender.pollIntervalMs", 30000);

// Bloodhound GitHub Releases self-updater (stock Firefox updater remains disabled)
pref("bloodhound.updater.enabled", true);
pref("bloodhound.updater.repo", "Siebe-Uy/bloodhound");
pref("bloodhound.updater.checkIntervalMs", 43200000);
pref("bloodhound.updater.etag", "");
pref("bloodhound.updater.lastCheckMs", "0");
pref("bloodhound.updater.skippedVersion", "");

// Container support (required for container-backed workspaces)
pref("privacy.userContext.enabled", true);
pref("privacy.userContext.ui.enabled", true);

// Disable AI / ML UI widgets and block all Firefox AI Controls by default
pref("browser.ml.enable", false);
pref("browser.ml.chat.enabled", false);
pref("browser.ml.linkPreview.enabled", false);
pref("browser.smartwindow.enabled", false);
pref("extensions.ml.enabled", false);
pref("browser.ai.control.default", "blocked");
pref("browser.ai.control.translations", "blocked");
pref("browser.ai.control.pdfjsAltText", "blocked");
pref("browser.ai.control.smartTabGroups", "blocked");
pref("browser.ai.control.linkPreviewKeyPoints", "blocked");
pref("browser.ai.control.speechRecognition", "blocked");
pref("browser.ai.control.generatedWidgets", "blocked");
pref("browser.ai.control.sidebarChatbot", "blocked");
pref("browser.ai.control.smartWindow", "blocked");

// Disable telemetry, health reports, and crash report uploads
pref("toolkit.telemetry.enabled", false);
pref("toolkit.telemetry.unified", false);
pref("toolkit.telemetry.archive.enabled", false);
pref("toolkit.telemetry.server", "data:,");
pref("toolkit.telemetry.newProfilePing.enabled", false);
pref("toolkit.telemetry.shutdownPingSender.enabled", false);
pref("toolkit.telemetry.updatePing.enabled", false);
pref("toolkit.telemetry.bhrPing.enabled", false);
pref("toolkit.telemetry.firstShutdownPing.enabled", false);
pref("datareporting.healthreport.uploadEnabled", false);
pref("datareporting.policy.dataSubmissionEnabled", false);
pref("browser.ping-centre.telemetry", false);
pref("browser.tabs.crashReporting.sendReport", false);

// Disable studies, Normandy, and experiment loaders
pref("app.shield.optoutstudies.enabled", false);
pref("app.normandy.enabled", false);
pref("app.normandy.api_url", "");
pref("messaging-system.rsexperimentloader.enabled", false);

// Disable Pocket, sponsored content, and promotional nudges
pref("extensions.pocket.enabled", false);
pref("browser.newtabpage.activity-stream.feeds.section.topstories", false);
pref("browser.newtabpage.activity-stream.showSponsored", false);
pref("browser.newtabpage.activity-stream.showSponsoredTopSites", false);
pref("browser.newtabpage.activity-stream.feeds.telemetry", false);
pref("browser.newtabpage.activity-stream.telemetry", false);
pref("browser.urlbar.suggest.quicksuggest.sponsored", false);
pref("browser.urlbar.suggest.quicksuggest.nonsponsored", false);
pref("browser.discovery.enabled", false);
pref("extensions.htmlaboutaddons.recommendations.enabled", false);
pref("browser.vpn_promo.enabled", false);
pref("browser.promo.focus.enabled", false);

// Startup and memory tuning
pref("browser.startup.homepage", "chrome://bloodhound/content/bloodhound-newtab.html");
pref("browser.newtab.preload", false);
pref("browser.newtabpage.activity-stream.feeds.topsites", false);
pref("browser.newtabpage.activity-stream.default.sites", "");
pref("browser.shell.checkDefaultBrowser", false);
pref("browser.aboutwelcome.enabled", false);
pref("browser.startup.homepage_override.mstone", "ignore");
pref("browser.region.network.url", "");
pref("extensions.getAddons.cache.enabled", false);
pref("extensions.systemAddon.update.enabled", false);
pref("app.update.auto", false);
pref("browser.contentblocking.report.lockwise.enabled", false);
pref("browser.contentblocking.report.monitor.enabled", false);
pref("browser.contentblocking.report.proxy.enabled", false);
pref("browser.translations.enable", false);
pref("browser.places.interactions.enabled", false);
pref("browser.shopping.experience2023.enabled", false);
pref("browser.tabs.firefox-view", false);
pref("browser.profiles.enabled", false);
pref("browser.urlbar.quicksuggest.enabled", false);
pref("browser.urlbar.merino.enabled", false);
pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.addons", false);
pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.features", false);
pref("dom.ipc.processPrelaunch.fission.number", 1);
pref("browser.sessionstore.interval", 60000);
pref("browser.cache.disk.smart_size.enabled", false);
pref("browser.cache.disk.capacity", 262144);
pref("browser.cache.memory.capacity", 131072);
pref("browser.low_commit_space_threshold_percent", 20);
