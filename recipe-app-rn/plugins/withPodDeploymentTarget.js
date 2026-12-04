/**
 * Expo config plugin: raise every CocoaPods target's IPHONEOS_DEPLOYMENT_TARGET
 * to the app's own deployment target in the generated Podfile's post_install.
 *
 * `expo prebuild` regenerates ios/Podfile every build (ios/ is gitignored), so
 * this fix can't live in the Podfile itself — it must be reapplied here.
 *
 * Why: Xcode 27 only accepts deployment targets >= 15.0, and several pods
 * (GoogleSignIn, GTMAppAuth, AppAuth, PromisesObjC/Swift, nanopb,
 * GoogleUtilities, RNSVG, …) still declare 9.0–12.4 — mostly on their
 * `*_Privacy` resource-bundle targets. The archive then fails with:
 *   "The iOS deployment target 'IPHONEOS_DEPLOYMENT_TARGET' is set to 10.0,
 *    but the range of supported deployment target versions is 15.0 to 27.2.x."
 * Targets are only ever raised (never lowered) to the Podfile's platform, i.e.
 * `ios.deploymentTarget` from Podfile.properties.json or Expo's default.
 */
const { withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const MARKER = '# [withPodDeploymentTarget]';

const SNIPPET = `
    ${MARKER} raise pods below the app's deployment target (Xcode 27 rejects < 15.0)
    app_target = installer.aggregate_targets.first.platform.deployment_target.to_s
    installer.pods_project.targets.each do |target|
      target.build_configurations.each do |build_config|
        current = build_config.build_settings['IPHONEOS_DEPLOYMENT_TARGET']
        if current.nil? || Gem::Version.new(current) < Gem::Version.new(app_target)
          build_config.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = app_target
        end
      end
    end
`;

/** Matches the template's `react_native_post_install(...)` call through its closing paren line. */
const RN_POST_INSTALL = /^([ \t]*react_native_post_install\([\s\S]*?^[ \t]*\)[ \t]*\n)/m;

/**
 * Insert the deployment-target fix after `react_native_post_install(...)` so it
 * runs last. Idempotent; throws if the anchor is missing so a template change
 * fails the build loudly instead of silently dropping the fix.
 * @param {string} podfile
 * @returns {string}
 */
function addPodDeploymentTargetFix(podfile) {
  if (podfile.includes(MARKER)) return podfile;
  if (!RN_POST_INSTALL.test(podfile)) {
    throw new Error('withPodDeploymentTarget: react_native_post_install(...) not found in Podfile');
  }
  return podfile.replace(RN_POST_INSTALL, `$1${SNIPPET}`);
}

function withPodDeploymentTarget(config) {
  return withDangerousMod(config, [
    'ios',
    (config) => {
      const podfile = path.join(config.modRequest.platformProjectRoot, 'Podfile');
      fs.writeFileSync(podfile, addPodDeploymentTargetFix(fs.readFileSync(podfile, 'utf8')));
      return config;
    },
  ]);
}

module.exports = withPodDeploymentTarget;
module.exports.addPodDeploymentTargetFix = addPodDeploymentTargetFix;
module.exports.MARKER = MARKER;
