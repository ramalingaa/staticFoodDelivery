using System;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace Hyd3D.EditorTools
{
    // Project setup + CI build entry points (used by game-ci/unity-builder via buildMethod).
    public static class BuildScript
    {
        const string ScenePath = "Assets/Scenes/Main.unity";
        // !! Permanent once the app is published. Change it before the first store upload if you want a different one.
        public const string BundleId = "in.hyderabad3d.game";
        const string ProductName = "Hyderabad 3D";

        [MenuItem("Hyderabad 3D/Set up project")]
        public static void Setup()
        {
            if (!File.Exists(ScenePath))
            {
                Directory.CreateDirectory("Assets/Scenes");
                var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
                // fog is switched on at runtime; enabling it in the scene keeps the fog shader variants in builds
                RenderSettings.fog = true;
                RenderSettings.fogMode = FogMode.Linear;
                EditorSceneManager.SaveScene(scene, ScenePath);
            }
            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(ScenePath, true) };

            PlayerSettings.companyName = ProductName;
            PlayerSettings.productName = ProductName;
            PlayerSettings.SetApplicationIdentifier(NamedBuildTarget.Android, BundleId);
            PlayerSettings.SetApplicationIdentifier(NamedBuildTarget.iOS, BundleId);
            PlayerSettings.colorSpace = ColorSpace.Gamma;
            PlayerSettings.defaultInterfaceOrientation = UIOrientation.AutoRotation;
            PlayerSettings.allowedAutorotateToLandscapeLeft = true;
            PlayerSettings.allowedAutorotateToLandscapeRight = true;
            PlayerSettings.allowedAutorotateToPortrait = false;
            PlayerSettings.allowedAutorotateToPortraitUpsideDown = false;
            PlayerSettings.statusBarHidden = true;
            PlayerSettings.runInBackground = false;

            // Android
            PlayerSettings.SetScriptingBackend(NamedBuildTarget.Android, ScriptingImplementation.IL2CPP);
            PlayerSettings.Android.targetArchitectures = AndroidArchitecture.ARM64;
            PlayerSettings.Android.minSdkVersion = AndroidSdkVersions.AndroidApiLevel24;
            PlayerSettings.Android.targetSdkVersion = AndroidSdkVersions.AndroidApiLevelAuto;
            PlayerSettings.Android.forceInternetPermission = true;
            PlayerSettings.Android.renderOutsideSafeArea = true;

            // iOS
            PlayerSettings.iOS.targetOSVersionString = "13.0";
            PlayerSettings.iOS.requiresFullScreen = true;
            PlayerSettings.iOS.hideHomeButton = false;

            // Old Input Manager (the game uses UnityEngine.Input and touch); 0 = Input Manager.
            var ps = AssetDatabase.LoadAllAssetsAtPath("ProjectSettings/ProjectSettings.asset").FirstOrDefault();
            if (ps != null)
            {
                var so = new SerializedObject(ps);
                var p = so.FindProperty("activeInputHandler");
                if (p != null) { p.intValue = 0; so.ApplyModifiedPropertiesWithoutUndo(); }
            }

            // Belt and braces: keep linear-fog shader variants regardless of scene settings.
            var gs = AssetDatabase.LoadAllAssetsAtPath("ProjectSettings/GraphicsSettings.asset").FirstOrDefault();
            if (gs != null)
            {
                var so = new SerializedObject(gs);
                var strip = so.FindProperty("m_FogStripping");
                var keep = so.FindProperty("m_FogKeepLinear");
                if (strip != null && keep != null)
                {
                    strip.intValue = 1;
                    if (keep.propertyType == SerializedPropertyType.Boolean) keep.boolValue = true; else keep.intValue = 1;
                    so.ApplyModifiedPropertiesWithoutUndo();
                }
            }

            var icon = AssetDatabase.LoadAssetAtPath<Texture2D>("Assets/Icons/icon-1024.png");
            if (icon != null) PlayerSettings.SetIcons(NamedBuildTarget.Unknown, new[] { icon }, IconKind.Any);

            AssetDatabase.SaveAssets();
            Debug.Log("Hyderabad 3D: project set up (" + BundleId + ")");
        }

        [MenuItem("Hyderabad 3D/Build Android (AAB)")]
        public static void BuildAndroid()
        {
            Setup();
            string path = Arg("-customBuildPath", "Builds/Android/hyderabad3d.aab");
            bool aab = Arg("-androidExportType", "androidAppBundle") != "androidPackage";
            if (!path.EndsWith(".aab") && !path.EndsWith(".apk")) path = Path.Combine(path, aab ? "hyderabad3d.aab" : "hyderabad3d.apk");
            EditorUserBuildSettings.buildAppBundle = aab;
            PlayerSettings.bundleVersion = Arg("-buildVersion", GameVersion());
            if (int.TryParse(Arg("-androidVersionCode", ""), out int code)) PlayerSettings.Android.bundleVersionCode = code;

            string ks = Arg("-androidKeystoreName", "");
            if (!string.IsNullOrEmpty(ks) && File.Exists(ks))
            {
                PlayerSettings.Android.useCustomKeystore = true;
                PlayerSettings.Android.keystoreName = Path.GetFullPath(ks);
                PlayerSettings.Android.keystorePass = Arg("-androidKeystorePass", "");
                PlayerSettings.Android.keyaliasName = Arg("-androidKeyaliasName", "");
                PlayerSettings.Android.keyaliasPass = Arg("-androidKeyaliasPass", "");
            }
            else
            {
                PlayerSettings.Android.useCustomKeystore = false; // debug-signed: fine for testing, not for the Play Store
                Debug.LogWarning("No keystore given: building a debug-signed bundle.");
            }
            Build(BuildTarget.Android, path);
        }

        [MenuItem("Hyderabad 3D/Build iOS (Xcode project)")]
        public static void BuildIOS()
        {
            Setup();
            string path = Arg("-customBuildPath", "Builds/iOS");
            PlayerSettings.bundleVersion = Arg("-buildVersion", GameVersion());
            string build = Arg("-iosBuildNumber", "");
            if (!string.IsNullOrEmpty(build)) PlayerSettings.iOS.buildNumber = build;
            string team = Environment.GetEnvironmentVariable("APPLE_TEAM_ID");
            if (!string.IsNullOrEmpty(team)) { PlayerSettings.iOS.appleDeveloperTeamID = team; PlayerSettings.iOS.appleEnableAutomaticSigning = true; }
            Build(BuildTarget.iOS, path);
        }

        static void Build(BuildTarget target, string path)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(path)) ?? ".");
            var report = BuildPipeline.BuildPlayer(new BuildPlayerOptions
            {
                scenes = new[] { ScenePath },
                locationPathName = path,
                target = target,
                options = BuildOptions.None,
            });
            Debug.Log("Build " + target + ": " + report.summary.result + ", " + report.summary.totalSize / 1048576 + " MB, " + report.summary.totalErrors + " errors");
            if (Application.isBatchMode) EditorApplication.Exit(report.summary.result == BuildResult.Succeeded ? 0 : 1);
        }

        static string GameVersion()
        {
            // keep in sync with GameConfig.Version
            return "0.1.0";
        }

        static string Arg(string name, string fallback)
        {
            var a = Environment.GetCommandLineArgs();
            for (int i = 0; i < a.Length - 1; i++) if (a[i] == name && !a[i + 1].StartsWith("-")) return a[i + 1];
            return fallback;
        }
    }
}
