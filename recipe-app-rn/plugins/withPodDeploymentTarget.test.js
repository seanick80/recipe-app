const { describe, expect, it } = require('@jest/globals');
const fs = require('fs');

const { addPodDeploymentTargetFix, MARKER } = require('./withPodDeploymentTarget');

// The Podfiles `expo prebuild` generates (expo-template-bare-minimum@57 / @58).
const FIXTURES = {
  'SDK 57': require.resolve('./__fixtures__/Podfile.sdk57'),
  'SDK 58': require.resolve('./__fixtures__/Podfile.sdk58'),
};

describe.each(Object.entries(FIXTURES))('addPodDeploymentTargetFix (%s template)', (_sdk, fixture) => {
  const TEMPLATE = fs.readFileSync(fixture, 'utf8');

  it('inserts the fix inside post_install, after react_native_post_install(...)', () => {
    const out = addPodDeploymentTargetFix(TEMPLATE);
    const postInstall = out.indexOf('post_install do |installer|');
    const rnCall = out.indexOf('react_native_post_install(');
    const fix = out.indexOf(MARKER);
    const blockEnd = out.indexOf('\n  end\nend', fix);

    expect(postInstall).toBeGreaterThan(-1);
    expect(rnCall).toBeGreaterThan(postInstall);
    expect(fix).toBeGreaterThan(rnCall);
    expect(blockEnd).toBeGreaterThan(fix); // still inside post_install / target blocks
    expect(out).toContain("build_config.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = app_target");
  });

  it('leaves the rest of the Podfile untouched', () => {
    const out = addPodDeploymentTargetFix(TEMPLATE);
    const removed = out.split(MARKER)[0].trimEnd();
    expect(TEMPLATE.startsWith(removed)).toBe(true);
    expect(out.length).toBeGreaterThan(TEMPLATE.length);
  });

  it('only raises targets (never lowers) using a Gem::Version comparison', () => {
    const out = addPodDeploymentTargetFix(TEMPLATE);
    expect(out).toContain('Gem::Version.new(current) < Gem::Version.new(app_target)');
  });

  it('keeps Ruby blocks balanced', () => {
    const count = (s, re) => (s.match(re) || []).length;
    const out = addPodDeploymentTargetFix(TEMPLATE);
    const opens = count(out, /\bdo\b|^\s*if\b/gm) - count(TEMPLATE, /\bdo\b|^\s*if\b/gm);
    const ends = count(out, /^\s*end\b/gm) - count(TEMPLATE, /^\s*end\b/gm);
    expect(opens).toBe(3); // targets.each do, build_configurations.each do, if
    expect(ends).toBe(3);
  });

  it('is idempotent', () => {
    const once = addPodDeploymentTargetFix(TEMPLATE);
    expect(addPodDeploymentTargetFix(once)).toBe(once);
  });

  it('throws when the template no longer has react_native_post_install', () => {
    expect(() => addPodDeploymentTargetFix("platform :ios, '16.4'\n")).toThrow(/react_native_post_install/);
  });
});
