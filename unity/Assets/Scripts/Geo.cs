using System;
using UnityEngine;

namespace Hyd3D
{
    public static class GameConfig
    {
        // Public base URL of the baked tiles (Cloudflare R2 public bucket or custom domain), ending in "/v1/".
        // CI replaces this from the TILE_BASE_URL repository variable (see .github/workflows/build-*.yml).
        public const string TileBaseUrl = "https://REPLACE_WITH_TILE_HOST/hyd3d/v1/";
        public const string Version = "0.1.0";
        public const int DeckLayer = 8;
    }

    public struct Place
    {
        public string name; public double lat, lon;
        public Place(string n, double la, double lo) { name = n; lat = la; lon = lo; }
    }

    public class RaceDef
    {
        public string name, blurb;
        public Place[] points; // points[0] = start, the rest are checkpoints in order
        public RaceDef(string n, string b, params Place[] p) { name = n; blurb = b; points = p; }
    }

    // Same projection and tile grid as web/js/geo.js, in Unity's frame: x = east, z = north, metres.
    public static class Geo
    {
        public const double LAT0 = 17.385, LON0 = 78.4867, MLAT = 110574.0, TILE = 0.01;
        public static readonly double MLON = 111320.0 * Math.Cos(LAT0 * Math.PI / 180.0);
        public const double S = 17.24, N = 17.58, W = 78.20, E = 78.66;

        public static Vector2 ToXZ(double lat, double lon) => new Vector2((float)((lon - LON0) * MLON), (float)((lat - LAT0) * MLAT));
        public static void ToLatLon(float x, float z, out double lat, out double lon) { lat = LAT0 + z / MLAT; lon = LON0 + x / MLON; }
        public static Vector2Int TileOf(double lat, double lon) => new Vector2Int((int)Math.Floor(lon / TILE + 1e-9), (int)Math.Floor(lat / TILE + 1e-9));
        public static Vector2Int TileAt(float x, float z) { ToLatLon(x, z, out var la, out var lo); return TileOf(la, lo); }
        public static string Key(int ix, int iy) => ix + "_" + iy;

        // x range = west..east, y range = south..north (world z)
        public static Rect TileRect(int ix, int iy)
        {
            double s = Math.Round(iy * TILE, 4), w = Math.Round(ix * TILE, 4);
            Vector2 a = ToXZ(s, w), b = ToXZ(s + TILE, w + TILE);
            return Rect.MinMaxRect(a.x, a.y, b.x, b.y);
        }
        public static bool InBounds(int ix, int iy)
        {
            double s = iy * TILE, w = ix * TILE;
            return s + TILE > S && s < N && w + TILE > W && w < E;
        }
        public static bool InBounds(double lat, double lon) => lat > S && lat < N && lon > W && lon < E;

        // Approximate centres; the car is always snapped to the nearest real road after the area loads.
        public static readonly Place[] Places =
        {
            new Place("Charminar", 17.3616, 78.4747), new Place("Tank Bund", 17.4185, 78.4785),
            new Place("Hitech City", 17.4504, 78.3810), new Place("Gachibowli", 17.4401, 78.3489),
            new Place("Jubilee Hills", 17.4318, 78.4072), new Place("Banjara Hills", 17.4126, 78.4482),
            new Place("Ameerpet", 17.4375, 78.4482), new Place("Begumpet", 17.4447, 78.4664),
            new Place("Secunderabad", 17.4337, 78.5016), new Place("Kukatpally", 17.4849, 78.4138),
            new Place("Golconda Fort", 17.3833, 78.4011), new Place("Mehdipatnam", 17.3960, 78.4381),
            new Place("Koti", 17.3850, 78.4867), new Place("Uppal", 17.4018, 78.5602),
            new Place("LB Nagar", 17.3457, 78.5522), new Place("Kondapur", 17.4697, 78.3578),
            new Place("Madhapur", 17.4483, 78.3915), new Place("Dilsukhnagar", 17.3688, 78.5247),
        };

        // Checkpoint races. Points are approximate and get snapped to the nearest road (within 200 m) as tiles load.
        public static readonly RaceDef[] Races =
        {
            new RaceDef("Old City Dash", "Charminar to Koti through Madina and Afzal Gunj",
                new Place("Charminar", 17.3616, 78.4747), new Place("Madina", 17.3668, 78.4726),
                new Place("Afzal Gunj", 17.3727, 78.4752), new Place("Chaderghat", 17.3790, 78.4810),
                new Place("Koti", 17.3850, 78.4867)),
            new RaceDef("Tank Bund Run", "Along the Hussain Sagar shore, south to north",
                new Place("Liberty", 17.4045, 78.4771), new Place("Tank Bund south", 17.4130, 78.4775),
                new Place("Tank Bund", 17.4200, 78.4800), new Place("Tank Bund north", 17.4275, 78.4840),
                new Place("Kavadiguda", 17.4320, 78.4900)),
            new RaceDef("Cyber Sprint", "Hitech City to Jubilee Hills Checkpost",
                new Place("Cyber Towers", 17.4504, 78.3810), new Place("Mindspace", 17.4440, 78.3790),
                new Place("Inorbit", 17.4346, 78.3867), new Place("Durgam Cheruvu", 17.4300, 78.3960),
                new Place("Jubilee Hills Checkpost", 17.4318, 78.4072)),
            new RaceDef("Secunderabad Express", "Station to Ameerpet via Paradise and Begumpet",
                new Place("Secunderabad Station", 17.4337, 78.5016), new Place("Paradise", 17.4410, 78.4890),
                new Place("Begumpet", 17.4447, 78.4664), new Place("Ameerpet", 17.4375, 78.4482)),
        };

        public static string NearPlace(float x, float z)
        {
            string best = null; float bd = float.MaxValue;
            foreach (var p in Places) { float d = (ToXZ(p.lat, p.lon) - new Vector2(x, z)).magnitude; if (d < bd) { bd = d; best = p.name; } }
            return bd < 3500 ? "near " + best : "Hyderabad";
        }
    }
}
