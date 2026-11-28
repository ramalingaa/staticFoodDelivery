using System;
using System.IO;
using System.IO.Compression;
using System.Text;
using UnityEngine;

namespace Hyd3D
{
    // Mesh group ids written by pipeline/src/encode.js
    public enum Group { Walls = 0, Solid = 1, RoadMarked = 2, RoadPlain = 3, Deck = 4, Water = 5, Green = 6 }

    public class MeshGroup
    {
        public Group id;
        public Vector3[] pos, nor;
        public Color32[] col;
        public Vector2[] uv;
        public int[] idx;
    }

    public class TileData
    {
        public int ix, iy;
        public Vector2 origin;          // world x, z of the tile centre; mesh positions are relative to it
        public MeshGroup[] groups;
        public float[] coll;            // building wall segments: x1, z1, x2, z2 (world)
        public float[] segs;            // road segments: x1, z1, x2, z2, y1, y2, width (world)
        public byte[] rank;             // road class rank per segment (9 motorway .. 1 track)
        public ushort[] nameIdx;
        public string[] names;
    }

    // Reads the HYD3 v1 tile format. Pure C#, safe to call from a worker thread.
    public static class TileParser
    {
        const float Q = 1f / 16f;

        public static TileData Parse(byte[] gz)
        {
            byte[] raw;
            using (var ms = new MemoryStream(gz))
            using (var z = new GZipStream(ms, CompressionMode.Decompress))
            using (var o = new MemoryStream())
            {
                z.CopyTo(o);
                raw = o.ToArray();
            }

            using (var br = new BinaryReader(new MemoryStream(raw)))
            {
                string magic = Encoding.ASCII.GetString(br.ReadBytes(4));
                if (magic != "HYD3") throw new Exception("Not a Hyderabad 3D tile");
                int version = br.ReadUInt16();
                if (version != 1) throw new Exception("Unsupported tile version " + version);
                br.ReadUInt16();

                var t = new TileData();
                t.ix = br.ReadInt32();
                t.iy = br.ReadInt32();
                t.origin = new Vector2(br.ReadSingle(), br.ReadSingle());

                int ng = br.ReadByte();
                t.groups = new MeshGroup[ng];
                for (int g = 0; g < ng; g++)
                {
                    var mg = new MeshGroup();
                    mg.id = (Group)br.ReadByte();
                    bool hasUV = br.ReadByte() != 0;
                    int n = (int)br.ReadUInt32();

                    byte[] pb = br.ReadBytes(n * 6);
                    var ps = new short[n * 3];
                    Buffer.BlockCopy(pb, 0, ps, 0, pb.Length);
                    byte[] nb = br.ReadBytes(n * 4);
                    byte[] cb = br.ReadBytes(n * 4);

                    mg.pos = new Vector3[n];
                    mg.nor = new Vector3[n];
                    mg.col = new Color32[n];
                    mg.idx = new int[n];
                    for (int i = 0; i < n; i++)
                    {
                        mg.pos[i] = new Vector3(ps[i * 3] * Q, ps[i * 3 + 1] * Q, ps[i * 3 + 2] * Q);
                        mg.nor[i] = new Vector3((sbyte)nb[i * 4] / 127f, (sbyte)nb[i * 4 + 1] / 127f, (sbyte)nb[i * 4 + 2] / 127f);
                        mg.col[i] = new Color32(cb[i * 4], cb[i * 4 + 1], cb[i * 4 + 2], 255);
                        mg.idx[i] = i;
                    }
                    if (hasUV)
                    {
                        byte[] ub = br.ReadBytes(n * 8);
                        var uf = new float[n * 2];
                        Buffer.BlockCopy(ub, 0, uf, 0, ub.Length);
                        mg.uv = new Vector2[n];
                        for (int i = 0; i < n; i++) mg.uv[i] = new Vector2(uf[i * 2], uf[i * 2 + 1]);
                    }
                    t.groups[g] = mg;
                }

                int nc = (int)br.ReadUInt32();
                t.coll = ReadFloats(br, nc * 4);

                int ns = (int)br.ReadUInt32();
                t.segs = ReadFloats(br, ns * 7);
                t.rank = br.ReadBytes(ns);
                byte[] nib = br.ReadBytes(ns * 2);
                t.nameIdx = new ushort[ns];
                Buffer.BlockCopy(nib, 0, t.nameIdx, 0, nib.Length);

                int nn = br.ReadUInt16();
                t.names = new string[nn];
                for (int i = 0; i < nn; i++)
                {
                    int len = br.ReadUInt16();
                    t.names[i] = Encoding.UTF8.GetString(br.ReadBytes(len));
                }
                return t;
            }
        }

        static float[] ReadFloats(BinaryReader br, int count)
        {
            byte[] b = br.ReadBytes(count * 4);
            var f = new float[count];
            Buffer.BlockCopy(b, 0, f, 0, b.Length);
            return f;
        }
    }
}
