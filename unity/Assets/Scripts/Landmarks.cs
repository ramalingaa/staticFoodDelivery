using UnityEngine;

namespace Hyd3D
{
    // Hand-built landmarks. The pipeline drops OSM buildings at these spots so they don't overlap.
    public static class Landmarks
    {
        public static void Build(Transform parent, TileStreamer world)
        {
            Charminar(parent, world);
        }

        static Transform Prim(PrimitiveType t, Transform parent, Vector3 pos, Vector3 scale, Material m)
        {
            var g = GameObject.CreatePrimitive(t);
            Object.Destroy(g.GetComponent<Collider>());
            g.transform.SetParent(parent, false);
            g.transform.localPosition = pos;
            g.transform.localScale = scale;
            g.GetComponent<MeshRenderer>().sharedMaterial = m;
            return g.transform;
        }

        static void Charminar(Transform parent, TileStreamer world)
        {
            var root = new GameObject("Charminar").transform;
            root.SetParent(parent, false);
            var p = Geo.ToXZ(17.36156, 78.47466);
            root.position = new Vector3(p.x, 0f, p.y);
            var stone = WorldMaterials.Lit(new Color(0.86f, 0.8f, 0.67f), false, null);
            var dark = WorldMaterials.Lit(new Color(0.43f, 0.36f, 0.29f), false, null);

            Prim(PrimitiveType.Cube, root, new Vector3(0, 10.5f, 0), new Vector3(20, 21, 20), stone);
            Prim(PrimitiveType.Cube, root, new Vector3(0, 23.5f, 0), new Vector3(18.6f, 5, 18.6f), stone);
            for (int i = 0; i < 4; i++)
            {
                float a = i * 90f * Mathf.Deg2Rad;
                var n = new Vector3(Mathf.Sin(a), 0, Mathf.Cos(a));
                // arch: dark rectangle with a flattened disc on top = rounded arch
                var rect = Prim(PrimitiveType.Cube, root, n * 10.02f + Vector3.up * 7.5f, Vector3.one, dark);
                rect.localRotation = Quaternion.LookRotation(n);
                rect.localScale = new Vector3(11f, 15f, 0.2f);
                var top = Prim(PrimitiveType.Sphere, root, n * 10.02f + Vector3.up * 15f, Vector3.one, dark);
                top.localRotation = Quaternion.LookRotation(n);
                top.localScale = new Vector3(11f, 11f, 0.2f);
                // small gallery arches above
                for (int k = -1; k <= 1; k++)
                {
                    var side = new Vector3(n.z, 0, -n.x);
                    var g = Prim(PrimitiveType.Cube, root, n * 9.32f + side * (k * 5.2f) + Vector3.up * 23.5f, Vector3.one, dark);
                    g.localRotation = Quaternion.LookRotation(n);
                    g.localScale = new Vector3(3.2f, 3.4f, 0.2f);
                }
            }
            foreach (var c in new[] { new Vector2(-10, -10), new Vector2(10, -10), new Vector2(10, 10), new Vector2(-10, 10) })
            {
                Prim(PrimitiveType.Cylinder, root, new Vector3(c.x, 24.5f, c.y), new Vector3(3.4f, 24.5f, 3.4f), stone);
                foreach (float y in new[] { 21f, 31f, 41f })
                    Prim(PrimitiveType.Cylinder, root, new Vector3(c.x, y, c.y), new Vector3(5.2f, 0.6f, 5.2f), stone);
                Prim(PrimitiveType.Sphere, root, new Vector3(c.x, 50.5f, c.y), new Vector3(3.8f, 3.8f, 3.8f), stone);
                Prim(PrimitiveType.Cylinder, root, new Vector3(c.x, 54f, c.y), new Vector3(0.6f, 2.2f, 0.6f), stone);
            }
            // solid walls around the base and minarets
            float h = 11.8f, x = p.x, z = p.y;
            world.AddStaticWalls(new[] { x - h, z - h, x + h, z - h, x + h, z - h, x + h, z + h, x + h, z + h, x - h, z + h, x - h, z + h, x - h, z - h });
        }
    }
}
