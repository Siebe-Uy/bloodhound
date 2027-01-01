// Bloodhound default preferences (loaded from Contents/Resources/defaults/pref/).
// Stock Mozilla Firefox Sync (identity.fxaccounts.enabled) is intentionally left
// available and dormant unless the user signs in.

// Vertical tabs & Bloodhound sidebar / suspender defaults
pref("sidebar.revamp", true);
pref("sidebar.verticalTabs", true);
pref("bloodhound.sidebar.compactMode", false);
pref("bloodhound.suspender.normalIdleMs", 1800000);
pref("bloodhound.suspender.warnIdleMs", 300000);
pref("bloodhound.suspender.criticalIdleMs", 60000);
pref("bloodhound.suspender.pollIntervalMs", 30000);

// Container support (required for container-backed workspaces)
pref("privacy.userContext.enabled", true);
pref("privacy.userContext.ui.enabled", true);

// Disable AI / ML UI widgets
pref("browser.ml.enable", false);
pref("browser.ml.chat.enabled", false);
pref("browser.ml.linkPreview.enabled", false);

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
pref("browser.newtabpage.activity-stream.feeds.topsites", false);
pref("browser.newtabpage.activity-stream.default.sites", "");
pref("browser.shell.checkDefaultBrowser", false);
pref("browser.aboutwelcome.enabled", false);
pref("browser.startup.homepage_override.mstone", "ignore");
pref("browser.sessionstore.interval", 60000);
pref("browser.cache.disk.smart_size.enabled", false);
pref("browser.cache.disk.capacity", 262144);
pref("browser.cache.memory.capacity", 131072);
pref("browser.low_commit_space_threshold_percent", 20);
