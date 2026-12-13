// Partage d'écran sur iPhone : ajoute à l'app la petite extension « ZemboEcran » (targets/ZemboEcran), qui filme
// l'écran pendant un live, et le dossier privé partagé entre elle et l'app (App Group).
const fs = require('fs');
const path = require('path');
const { withEntitlementsPlist, withInfoPlist, withXcodeProject, withDangerousMod, AndroidConfig } = require('expo/config-plugins');

const NAME = 'ZemboEcran';
const GROUP_KEY = 'com.apple.security.application-groups';

const infoPlist = (version, build) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key><string>fr</string>
  <key>CFBundleDisplayName</key><string>Zembo</string>
  <key>CFBundleExecutable</key><string>$(EXECUTABLE_NAME)</string>
  <key>CFBundleIdentifier</key><string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleName</key><string>$(PRODUCT_NAME)</string>
  <key>CFBundlePackageType</key><string>XPC!</string>
  <key>CFBundleShortVersionString</key><string>${version}</string>
  <key>CFBundleVersion</key><string>${build}</string>
  <key>NSExtension</key>
  <dict>
    <key>NSExtensionPointIdentifier</key><string>com.apple.broadcast-services-upload</string>
    <key>NSExtensionPrincipalClass</key><string>$(PRODUCT_MODULE_NAME).SampleHandler</string>
    <key>RPBroadcastProcessMode</key><string>RPBroadcastProcessModeSampleBuffer</string>
  </dict>
</dict>
</plist>
`;
const entitlements = (group) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>${GROUP_KEY}</key>
  <array><string>${group}</string></array>
</dict>
</plist>
`;

module.exports = function withZemboEcran(config) {
  const appId = config.ios.bundleIdentifier;
  const extId = `${appId}.ecran`;
  const group = `group.${appId}`;

  config = withInfoPlist(config, (c) => {
    c.modResults.RTCAppGroupIdentifier = group;
    c.modResults.RTCScreenSharingExtension = extId;
    return c;
  });
  config = withEntitlementsPlist(config, (c) => {
    c.modResults[GROUP_KEY] = [...new Set([...(c.modResults[GROUP_KEY] || []), group])];
    return c;
  });
  config = withDangerousMod(config, [
    'ios',
    (c) => {
      const to = path.join(c.modRequest.platformProjectRoot, NAME);
      fs.mkdirSync(to, { recursive: true });
      fs.copyFileSync(path.join(c.modRequest.projectRoot, 'targets', NAME, 'SampleHandler.swift'), path.join(to, 'SampleHandler.swift'));
      fs.writeFileSync(path.join(to, 'Info.plist'), infoPlist(c.version, c.ios.buildNumber || '1'));
      fs.writeFileSync(path.join(to, `${NAME}.entitlements`), entitlements(group));
      return c;
    },
  ]);
  config = withXcodeProject(config, (c) => {
    const project = c.modResults;
    if (project.pbxTargetByName(NAME)) return c; // déjà ajoutée
    const objects = project.hash.project.objects;
    objects.PBXTargetDependency = objects.PBXTargetDependency || {};
    objects.PBXContainerItemProxy = objects.PBXContainerItemProxy || {};
    const files = project.addPbxGroup(['SampleHandler.swift', 'Info.plist', `${NAME}.entitlements`], NAME, NAME);
    const main = project.getFirstProject().firstProject.mainGroup;
    project.addToPbxGroup(files.uuid, main);
    const target = project.addTarget(NAME, 'app_extension', NAME, extId);
    project.addBuildPhase(['SampleHandler.swift'], 'PBXSourcesBuildPhase', 'Sources', target.uuid);
    project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid);
    project.addBuildPhase([], 'PBXResourcesBuildPhase', 'Resources', target.uuid);
    // mêmes réglages de signature que l'app
    const app = Object.values(project.pbxXCBuildConfigurationSection()).find((b) => b.buildSettings && String(b.buildSettings.PRODUCT_BUNDLE_IDENTIFIER).replace(/"/g, '') === appId);
    const team = (app && app.buildSettings.DEVELOPMENT_TEAM) || config.ios.appleTeamId;
    for (const b of Object.values(project.pbxXCBuildConfigurationSection())) {
      if (!b.buildSettings || String(b.buildSettings.PRODUCT_NAME).replace(/"/g, '') !== NAME) continue;
      Object.assign(b.buildSettings, {
        PRODUCT_BUNDLE_IDENTIFIER: `"${extId}"`,
        INFOPLIST_FILE: `${NAME}/Info.plist`,
        CODE_SIGN_ENTITLEMENTS: `${NAME}/${NAME}.entitlements`,
        CODE_SIGN_STYLE: 'Automatic',
        ...(team ? { DEVELOPMENT_TEAM: team } : {}),
        IPHONEOS_DEPLOYMENT_TARGET: '16.4',
        SWIFT_VERSION: '5.0',
        TARGETED_DEVICE_FAMILY: '"1"',
        MARKETING_VERSION: c.version,
        CURRENT_PROJECT_VERSION: c.ios.buildNumber || '1',
        APPLICATION_EXTENSION_API_ONLY: 'YES',
        SKIP_INSTALL: 'YES',
        LD_RUNPATH_SEARCH_PATHS: '"$(inherited) @executable_path/Frameworks @executable_path/../../Frameworks"',
      });
    }
    // Xcode range alors le groupe partagé dans les papiers Apple des deux parties
    const attributes = project.getFirstProject().firstProject.attributes;
    attributes.TargetAttributes = attributes.TargetAttributes || {};
    for (const uuid of [project.getFirstTarget().uuid, target.uuid]) {
      attributes.TargetAttributes[uuid] = {
        ...attributes.TargetAttributes[uuid],
        ProvisioningStyle: 'Automatic',
        ...(config.ios.appleTeamId ? { DevelopmentTeam: config.ios.appleTeamId } : {}),
        SystemCapabilities: { 'com.apple.ApplicationGroups.iOS': { enabled: 1 } },
      };
    }
    return c;
  });
  // Android : autorisation de filmer l'écran pendant un live
  config = AndroidConfig.Permissions.withPermissions(config, ['android.permission.FOREGROUND_SERVICE', 'android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION']);
  // versions construites par Expo : l'extension a aussi besoin de ses papiers Apple
  const eas = { ...(config.extra?.eas || {}) };
  const ext = { targetName: NAME, bundleIdentifier: extId, entitlements: { [GROUP_KEY]: [group] } };
  config.extra = { ...config.extra, eas: { ...eas, build: { experimental: { ios: { appExtensions: [ext] } } } } };
  return config;
};
