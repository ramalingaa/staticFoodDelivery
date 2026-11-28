using System.Collections.Generic;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;
using static Hyd3D.UIKit;

namespace Hyd3D
{
    // Landscape, thumb-first UI. Reference resolution 1920x1080; everything sits inside the device safe area.
    public class GameUI : MonoBehaviour
    {
        RectTransform safe, menu, races, settings, hud, pause, places, finish;
        Text menuStatus, road, area, speed, status, toast, raceTimer, raceInfo, countdown, finishTitle, finishBody, loading;
        Button vehBtn, camBtn, timeBtn;
        Image raceArrow, miniCp;
        RectTransform miniRot, miniMap, steerGroup;
        readonly Dictionary<string, RawImage> miniTiles = new Dictionary<string, RawImage>();
        readonly Dictionary<string, Button[]> segs = new Dictionary<string, Button[]>();
        Transform raceList;
        float toastT, hudT;
        Rect lastSafe;
        const float MiniScale = 0.6f; // canvas units per metre on the minimap (330 units ~ 550 m)

        Game G => Game.I;

        public void Build()
        {
            var cgo = new GameObject("UI", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
            cgo.transform.SetParent(transform, false);
            var canvas = cgo.GetComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            canvas.sortingOrder = 10;
            var sc = cgo.GetComponent<CanvasScaler>();
            sc.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            sc.referenceResolution = new Vector2(1920, 1080);
            sc.screenMatchMode = CanvasScaler.ScreenMatchMode.MatchWidthOrHeight;
            sc.matchWidthOrHeight = 1f; // fixed 1080 height; width grows on wide phones (>=1440 on 4:3 tablets)
            if (FindFirstObjectByType<EventSystem>() == null)
                new GameObject("EventSystem", typeof(EventSystem), typeof(StandaloneInputModule)).transform.SetParent(transform, false);

            safe = RT("safe", cgo.transform);
            Fill(safe);
            BuildHud(); BuildMenu(); BuildRaces(); BuildSettings(); BuildPause(); BuildPlaces(); BuildFinish();
            toast = Txt(safe, "", 40, Ink, TextAnchor.MiddleCenter, true);
            At(toast.rectTransform, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0, -250), new Vector2(1200, 80));
            toast.gameObject.AddComponent<Shadow>().effectDistance = new Vector2(2, -2);
            ShowMenu();
        }

        // ---------------- screens ----------------
        void BuildMenu()
        {
            menu = RT("menu", safe); Fill(menu);
            var side = Img(menu, "side", null, new Color(0.09f, 0.08f, 0.07f, 0.82f));
            At(side.rectTransform, new Vector2(0, 0.5f), new Vector2(0, 0.5f), new Vector2(-200, 0), new Vector2(1060, 2400));
            var title = Txt(menu, "HYDERABAD <color=#F2C40C>3D</color>", 124, Ink, TextAnchor.UpperLeft, true);
            At(title.rectTransform, new Vector2(0, 1), new Vector2(0, 1), new Vector2(90, -70), new Vector2(900, 150));
            var sub = Txt(menu, "Drive the real city. Every street, flyover and building, built from OpenStreetMap.", 34, Sand, TextAnchor.UpperLeft);
            At(sub.rectTransform, new Vector2(0, 1), new Vector2(0, 1), new Vector2(94, -215), new Vector2(760, 100));

            float y = -360;
            var free = Btn(menu, "FREE ROAM", 46, Yellow, Dark, () => G.StartFreeRoam());
            At((RectTransform)free.transform, new Vector2(0, 1), new Vector2(0, 1), new Vector2(90, y), new Vector2(620, 124));
            y -= 146;
            var rb = Btn(menu, "RACES", 40, GlassLight, Ink, () => ShowOnly(races));
            At((RectTransform)rb.transform, new Vector2(0, 1), new Vector2(0, 1), new Vector2(90, y), new Vector2(620, 108));
            y -= 128;
            vehBtn = Btn(menu, "", 36, GlassLight, Ink, () => { G.SetVehicle(!G.auto); RefreshLabels(); });
            At((RectTransform)vehBtn.transform, new Vector2(0, 1), new Vector2(0, 1), new Vector2(90, y), new Vector2(620, 108));
            y -= 128;
            var sb = Btn(menu, "SETTINGS", 36, GlassLight, Ink, () => ShowOnly(settings));
            At((RectTransform)sb.transform, new Vector2(0, 1), new Vector2(0, 1), new Vector2(90, y), new Vector2(620, 108));

            menuStatus = Txt(menu, "", 28, Yellow, TextAnchor.LowerLeft);
            At(menuStatus.rectTransform, new Vector2(0, 0), new Vector2(0, 0), new Vector2(94, 90), new Vector2(800, 60));
            var credit = Txt(menu, "Map data © OpenStreetMap contributors (ODbL)   ·   v" + GameConfig.Version, 24, new Color(1, 1, 1, 0.6f), TextAnchor.LowerLeft);
            At(credit.rectTransform, new Vector2(0, 0), new Vector2(0, 0), new Vector2(94, 36), new Vector2(900, 40));
        }

        RectTransform Card(string name, Vector2 size, string heading, System.Action back)
        {
            var root = RT(name, safe); Fill(root);
            var dim = Img(root, "dim", null, Dim); Fill(dim.rectTransform, -400);
            var card = Img(root, "card", round, new Color(0.1f, 0.09f, 0.08f, 0.96f));
            At(card.rectTransform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, size);
            var h = Txt(card.transform, heading, 56, Ink, TextAnchor.UpperLeft, true);
            At(h.rectTransform, new Vector2(0, 1), new Vector2(0, 1), new Vector2(56, -40), new Vector2(size.x - 360, 80));
            if (back != null)
            {
                var b = Btn(card.transform, "BACK", 32, GlassLight, Ink, back);
                At((RectTransform)b.transform, new Vector2(1, 1), new Vector2(1, 1), new Vector2(-40, -36), new Vector2(200, 92));
            }
            return card.rectTransform;
        }

        void BuildRaces()
        {
            var card = Card("races", new Vector2(1300, 940), "Races", () => ShowMenu());
            races = (RectTransform)card.parent;
            raceList = card;
            RefreshRaces();
        }
        void RefreshRaces()
        {
            foreach (Transform c in raceList) if (c.name.StartsWith("race:")) Destroy(c.gameObject);
            float y = -150;
            foreach (var r in Geo.Races)
            {
                var def = r;
                float best = PlayerPrefs.GetFloat("best." + r.name, 0f);
                var row = Btn(raceList, "", 10, GlassLight, Ink, () => G.StartRace(def));
                row.name = "race:" + r.name;
                At((RectTransform)row.transform, new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(0, y), new Vector2(1190, 172));
                Destroy(row.GetComponentInChildren<Text>().gameObject);
                var n = Txt(row.transform, r.name, 44, Ink, TextAnchor.UpperLeft, true);
                At(n.rectTransform, new Vector2(0, 1), new Vector2(0, 1), new Vector2(40, -26), new Vector2(760, 60));
                var bl = Txt(row.transform, r.blurb + "  ·  " + (r.points.Length - 1) + " checkpoints", 28, Sand, TextAnchor.UpperLeft);
                At(bl.rectTransform, new Vector2(0, 1), new Vector2(0, 1), new Vector2(40, -94), new Vector2(860, 60));
                var bt = Txt(row.transform, best > 0 ? "Best\n" + FormatTime(best) : "Not raced", 32, best > 0 ? Yellow : new Color(1, 1, 1, 0.5f), TextAnchor.MiddleRight, true);
                At(bt.rectTransform, new Vector2(1, 0.5f), new Vector2(1, 0.5f), new Vector2(-40, 0), new Vector2(300, 120));
                y -= 190;
            }
        }

        void BuildSettings()
        {
            var card = Card("settings", new Vector2(1300, 940), "Settings", () => ShowMenu());
            settings = (RectTransform)card.parent;
            float y = -170;
            Segment(card, "Graphics", "quality", new[] { "Low", "Medium", "High" }, ref y, i => G.SetQuality(i), () => G.quality);
            Segment(card, "Steering", "steer", new[] { "Buttons", "Tilt phone" }, ref y, i => G.SetTilt(i == 1), () => Controls.tilt ? 1 : 0);
            Segment(card, "Time of day", "time", new[] { "Day", "Evening", "Night" }, ref y, i => G.SetTime(i), () => G.timeOfDay);
            Segment(card, "Sound", "sound", new[] { "On", "Off" }, ref y, i => G.SetSound(i == 0), () => G.sound ? 0 : 1);
            var clear = Btn(card, "CLEAR DOWNLOADED MAP", 30, GlassLight, Ink, () => { G.world.ClearCache(false); Toast("Downloaded map cleared"); });
            At((RectTransform)clear.transform, new Vector2(0, 1), new Vector2(0, 1), new Vector2(56, y - 20), new Vector2(560, 96));
            var note = Txt(card, "Low graphics and a smaller view distance help older phones. The map you have driven is kept on the phone for offline play.", 26, Sand, TextAnchor.UpperLeft);
            At(note.rectTransform, new Vector2(0, 1), new Vector2(0, 1), new Vector2(660, y - 22), new Vector2(580, 120));
        }

        void Segment(RectTransform card, string label, string key, string[] opts, ref float y, System.Action<int> set, System.Func<int> get)
        {
            var l = Txt(card, label, 34, Sand, TextAnchor.MiddleLeft);
            At(l.rectTransform, new Vector2(0, 1), new Vector2(0, 1), new Vector2(56, y), new Vector2(300, 96));
            var arr = new Button[opts.Length];
            for (int i = 0; i < opts.Length; i++)
            {
                int idx = i;
                arr[i] = Btn(card, opts[i], 32, GlassLight, Ink, () => { set(idx); Highlight(key, get()); });
                At((RectTransform)arr[i].transform, new Vector2(0, 1), new Vector2(0, 1), new Vector2(360 + i * 290, y), new Vector2(270, 96));
            }
            segs[key] = arr;
            Highlight(key, get());
            y -= 130;
        }
        void Highlight(string key, int sel)
        {
            if (!segs.TryGetValue(key, out var arr)) return;
            for (int i = 0; i < arr.Length; i++)
            {
                arr[i].GetComponent<Image>().color = i == sel ? Sand : GlassLight;
                arr[i].GetComponentInChildren<Text>().color = i == sel ? Dark : Ink;
            }
        }

        void BuildHud()
        {
            hud = RT("hud", safe); Fill(hud);
            // top-left: pause + camera
            var p = Btn(hud, "II", 44, Glass, Ink, () => G.SetPaused(true));
            At((RectTransform)p.transform, new Vector2(0, 1), new Vector2(0, 1), new Vector2(36, -32), new Vector2(116, 116));
            camBtn = Btn(hud, "CAM", 28, Glass, Ink, () => { G.rig.Cycle(); Toast("Camera: " + CameraRig.Modes[G.rig.mode]); });
            At((RectTransform)camBtn.transform, new Vector2(0, 1), new Vector2(0, 1), new Vector2(168, -32), new Vector2(116, 116));

            // top-centre: road name
            var pill = Img(hud, "road", round, Glass);
            At(pill.rectTransform, new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(0, -28), new Vector2(760, 112));
            road = Txt(pill.transform, "", 38, Ink, TextAnchor.UpperCenter, true);
            At(road.rectTransform, new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(0, -12), new Vector2(720, 50));
            road.horizontalOverflow = HorizontalWrapMode.Overflow;
            area = Txt(pill.transform, "", 26, Sand, TextAnchor.UpperCenter);
            At(area.rectTransform, new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(0, -62), new Vector2(720, 40));

            // race overlay
            raceTimer = Txt(hud, "", 64, Yellow, TextAnchor.UpperCenter, true);
            At(raceTimer.rectTransform, new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(0, -150), new Vector2(600, 80));
            raceTimer.gameObject.AddComponent<Shadow>().effectDistance = new Vector2(2, -2);
            raceInfo = Txt(hud, "", 30, Ink, TextAnchor.UpperCenter, true);
            At(raceInfo.rectTransform, new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(0, -228), new Vector2(900, 50));
            raceInfo.gameObject.AddComponent<Shadow>().effectDistance = new Vector2(2, -2);
            raceArrow = Img(hud, "arrow", arrow, Yellow);
            At(raceArrow.rectTransform, new Vector2(0.5f, 1), new Vector2(0.5f, 0.5f), new Vector2(0, -320), new Vector2(110, 110));
            raceArrow.raycastTarget = false;
            countdown = Txt(hud, "", 260, Yellow, TextAnchor.MiddleCenter, true);
            At(countdown.rectTransform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0, 80), new Vector2(800, 320));
            countdown.gameObject.AddComponent<Shadow>().effectDistance = new Vector2(4, -4);

            // top-right: minimap
            var mini = Img(hud, "minimap", circle, new Color32(217, 204, 178, 255));
            At(mini.rectTransform, new Vector2(1, 1), new Vector2(1, 1), new Vector2(-36, -32), new Vector2(330, 330));
            mini.gameObject.AddComponent<Mask>().showMaskGraphic = true;
            miniRot = RT("rot", mini.transform);
            At(miniRot, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, Vector2.zero);
            miniMap = RT("map", miniRot);
            At(miniMap, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, Vector2.zero);
            miniCp = Img(miniMap, "cp", circle, Yellow);
            miniCp.rectTransform.sizeDelta = new Vector2(30, 30);
            var me = Img(mini.transform, "me", arrow, new Color32(196, 34, 46, 255));
            At(me.rectTransform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(46, 46));
            var ring = Img(mini.transform, "ring", circle, new Color(0, 0, 0, 0));
            Fill(ring.rectTransform);
            status = Txt(hud, "", 26, Yellow, TextAnchor.UpperCenter, true);
            At(status.rectTransform, new Vector2(1, 1), new Vector2(1, 1), new Vector2(-36, -370), new Vector2(420, 40));
            status.gameObject.AddComponent<Shadow>().effectDistance = new Vector2(2, -2);

            // speed (above the pedals)
            speed = Txt(hud, "0", 110, Ink, TextAnchor.LowerRight, true);
            At(speed.rectTransform, new Vector2(1, 0), new Vector2(1, 0), new Vector2(-60, 500), new Vector2(300, 130));
            speed.gameObject.AddComponent<Shadow>().effectDistance = new Vector2(3, -3);
            var kmh = Txt(hud, "km/h", 30, Sand, TextAnchor.LowerRight, true);
            At(kmh.rectTransform, new Vector2(1, 0), new Vector2(1, 0), new Vector2(-62, 470), new Vector2(200, 40));

            // thumbs: steering left, pedals right
            steerGroup = RT("steer", hud); Fill(steerGroup);
            Controls.left = Hold(steerGroup, "left", Glass, 220, new Vector2(0, 0), new Vector2(170, 170), arrow, 90f);
            Controls.right = Hold(steerGroup, "right", Glass, 220, new Vector2(0, 0), new Vector2(420, 170), arrow, -90f);
            Controls.gas = Hold(hud, "GAS", Green, 250, new Vector2(1, 0), new Vector2(-175, 175));
            Controls.brake = Hold(hud, "BRAKE", Red, 190, new Vector2(1, 0), new Vector2(-420, 130));
            Controls.drift = Hold(hud, "DRIFT", Glass, 150, new Vector2(1, 0), new Vector2(-130, 380));
            Controls.boost = Hold(hud, "BOOST", Glass, 150, new Vector2(1, 0), new Vector2(-335, 365));

            loading = Txt(hud, "", 44, Ink, TextAnchor.MiddleCenter, true);
            At(loading.rectTransform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0, -60), new Vector2(1000, 80));
            loading.gameObject.AddComponent<Shadow>().effectDistance = new Vector2(3, -3);
        }

        void BuildPause()
        {
            var card = Card("pause", new Vector2(900, 960), "Paused", null);
            pause = (RectTransform)card.parent;
            float y = -160;
            System.Action<Button> place = b => { At((RectTransform)b.transform, new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(0, y), new Vector2(780, 104)); y -= 122; };
            place(Btn(card, "RESUME", 40, Yellow, Dark, () => G.SetPaused(false)));
            place(Btn(card, "GO TO A PLACE", 34, GlassLight, Ink, () => ShowOnly(places)));
            place(Btn(card, "BACK ON THE ROAD", 34, GlassLight, Ink, () => { G.Respawn(); G.SetPaused(false); }));
            timeBtn = Btn(card, "", 34, GlassLight, Ink, () => { G.SetTime((G.timeOfDay + 1) % 3); RefreshLabels(); });
            place(timeBtn);
            var vb = Btn(card, "SWITCH VEHICLE", 34, GlassLight, Ink, () => { G.SetVehicle(!G.auto); Toast(G.car.spec.name); });
            place(vb);
            place(Btn(card, "MAIN MENU", 34, GlassLight, Ink, () => G.OpenMenu()));
        }

        void BuildPlaces()
        {
            var card = Card("places", new Vector2(1400, 960), "Go to a place", () => ShowOnly(pause));
            places = (RectTransform)card.parent;
            for (int i = 0; i < Geo.Places.Length; i++)
            {
                var p = Geo.Places[i];
                int col = i % 3, row = i / 3;
                var b = Btn(card, p.name, 32, GlassLight, Ink, () => { G.SetPaused(false); G.Teleport(p, null); });
                At((RectTransform)b.transform, new Vector2(0, 1), new Vector2(0, 1), new Vector2(56 + col * 450, -150 - row * 120), new Vector2(430, 104));
            }
        }

        void BuildFinish()
        {
            var card = Card("finish", new Vector2(1000, 700), "", null);
            finish = (RectTransform)card.parent;
            finishTitle = Txt(card, "", 72, Yellow, TextAnchor.UpperCenter, true);
            At(finishTitle.rectTransform, new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(0, -60), new Vector2(900, 100));
            finishBody = Txt(card, "", 40, Ink, TextAnchor.UpperCenter);
            At(finishBody.rectTransform, new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(0, -190), new Vector2(900, 200));
            var again = Btn(card, "RACE AGAIN", 34, Yellow, Dark, () => G.StartRace(G.race.def));
            At((RectTransform)again.transform, new Vector2(0.5f, 0), new Vector2(0.5f, 0), new Vector2(-240, 60), new Vector2(440, 110));
            var roam = Btn(card, "FREE ROAM", 34, GlassLight, Ink, () => { G.race.Stop(); G.StartFreeRoam(); });
            At((RectTransform)roam.transform, new Vector2(0.5f, 0), new Vector2(0.5f, 0), new Vector2(240, 60), new Vector2(440, 110));
        }

        // ---------------- navigation ----------------
        void ShowOnly(RectTransform which)
        {
            foreach (var r in new[] { menu, races, settings, hud, pause, places, finish }) r.gameObject.SetActive(r == which);
            if (which == races) RefreshRaces();
            RefreshLabels();
        }
        public void ShowMenu() => ShowOnly(menu);
        public void ShowHud() => ShowOnly(hud);
        public void ShowPause() => ShowOnly(pause);
        public void ShowFinish(string title, string body)
        {
            ShowOnly(finish);
            finishTitle.text = title; finishBody.text = body;
        }
        public void RefreshLabels()
        {
            if (vehBtn != null) SetLabel(vehBtn, "RIDE:  " + G.car.spec.name.ToUpper());
            if (timeBtn != null) SetLabel(timeBtn, "TIME:  " + Game.TimeNames[G.timeOfDay].ToUpper());
            foreach (var k in new List<string>(segs.Keys))
                Highlight(k, k == "quality" ? G.quality : k == "steer" ? (Controls.tilt ? 1 : 0) : k == "time" ? G.timeOfDay : (G.sound ? 0 : 1));
        }
        public void Toast(string s) { toast.text = s; toastT = 2f; }
        public static string FormatTime(float t) => string.Format("{0}:{1:00.0}", (int)(t / 60f), t % 60f);

        // ---------------- per frame ----------------
        void Update()
        {
            if (G == null) return;
            var sa = Screen.safeArea;
            if (sa != lastSafe && Screen.width > 0 && Screen.height > 0)
            {
                lastSafe = sa;
                safe.anchorMin = new Vector2(sa.xMin / Screen.width, sa.yMin / Screen.height);
                safe.anchorMax = new Vector2(sa.xMax / Screen.width, sa.yMax / Screen.height);
                safe.offsetMin = safe.offsetMax = Vector2.zero;
            }
            toastT -= Time.unscaledDeltaTime;
            toast.gameObject.SetActive(toastT > 0f);

            if (menu.gameObject.activeSelf)
                menuStatus.text = G.world.manifestFailed ? "Can't reach the map server. Check your connection." : G.world.status;

            if (!hud.gameObject.activeSelf) return;
            var car = G.car;
            speed.text = Mathf.RoundToInt(Mathf.Abs(car.vF) * 3.6f).ToString();
            steerGroup.gameObject.SetActive(!Controls.tilt);
            loading.text = G.Spawning ? (G.world.manifestFailed ? "Can't reach the map server" : "Loading map…") : "";
            status.text = G.world.status;

            hudT -= Time.unscaledDeltaTime;
            if (hudT <= 0f)
            {
                hudT = 0.3f;
                var r = G.world.NearestRoad(car.pos.x, car.pos.y, 40f, car.y, false);
                road.text = r.found && r.dist < 25f ? (string.IsNullOrEmpty(r.name) ? "Unnamed road" : r.name) : "Off road";
                area.text = Geo.NearPlace(car.pos.x, car.pos.y);
                UpdateMiniTiles();
            }
            // minimap: heading-up
            miniRot.localEulerAngles = new Vector3(0, 0, car.yaw * Mathf.Rad2Deg);
            miniMap.anchoredPosition = -car.pos * MiniScale;

            // race overlay
            var rc = G.race;
            bool racing = rc.phase != RaceManager.Phase.None;
            raceTimer.gameObject.SetActive(racing); raceInfo.gameObject.SetActive(racing); raceArrow.gameObject.SetActive(racing && rc.phase == RaceManager.Phase.Running);
            miniCp.gameObject.SetActive(racing);
            countdown.text = rc.phase == RaceManager.Phase.Countdown ? Mathf.CeilToInt(rc.countdown).ToString() : rc.phase == RaceManager.Phase.Running && rc.time < 0.8f ? "GO!" : "";
            if (racing)
            {
                raceTimer.text = FormatTime(rc.time);
                raceInfo.text = rc.phase == RaceManager.Phase.Loading ? "Loading " + rc.def.name + "…" : "Checkpoint " + rc.next + "/" + (rc.def.points.Length - 1) + "  ·  " + rc.NextName + "  ·  " + Mathf.RoundToInt(rc.NextDistance) + " m";
                var cp = rc.NextPoint;
                miniCp.rectTransform.anchoredPosition = cp * MiniScale;
                var cam = G.rig.transform;
                float camYaw = Mathf.Atan2(cam.forward.x, cam.forward.z);
                float bearing = Mathf.Atan2(cp.x - car.pos.x, cp.y - car.pos.y);
                raceArrow.rectTransform.localEulerAngles = new Vector3(0, 0, -(bearing - camYaw) * Mathf.Rad2Deg);
            }
        }

        void UpdateMiniTiles()
        {
            var seen = new HashSet<string>();
            foreach (var t in G.world.wanted)
            {
                if (t.mini == null || t.state != TileState.Ready) continue;
                seen.Add(t.key);
                if (miniTiles.ContainsKey(t.key)) continue;
                var ri = RT("m" + t.key, miniMap).gameObject.AddComponent<RawImage>();
                ri.texture = t.mini; ri.raycastTarget = false;
                var r = Geo.TileRect(t.ix, t.iy);
                At(ri.rectTransform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), r.center * MiniScale, r.size * MiniScale);
                ri.transform.SetAsFirstSibling();
                miniTiles[t.key] = ri;
            }
            foreach (var k in new List<string>(miniTiles.Keys))
                if (!seen.Contains(k)) { if (miniTiles[k] != null) Destroy(miniTiles[k].gameObject); miniTiles.Remove(k); }
        }
    }
}
