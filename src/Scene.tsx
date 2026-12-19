import React, { useMemo, useRef } from "react";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as T from "three";
import { Probe, roadOffset } from "./core";
type XYZ = [number, number, number];
function Block({
  at,
  size,
  color,
  angle = 0,
}: {
  at: XYZ;
  size: XYZ;
  color: string;
  angle?: number;
}) {
  return (
    <mesh position={at} rotation-x={angle}>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} />
    </mesh>
  );
}
// Cross sections along the vehicle, with chamfered shoulders and a curved crown.
function shell(sections: number[][]) {
  const vertices: number[] = [],
    indices: number[] = [];
  sections.forEach(([z, w, b, h], i) => {
    const ring = [
      [0, h],
      [0.74, h - 0.018],
      [0.93, h - 0.07],
      [1, h - 0.16],
      [1, b + 0.1],
      [0.86, b],
      [0, b],
      [-0.86, b],
      [-1, b + 0.1],
      [-1, h - 0.16],
      [-0.93, h - 0.07],
      [-0.74, h - 0.018],
    ];
    ring.forEach(([x, y], j) => {
      vertices.push(x * w, y, z);
      const n = 12 * i + j,
        k = 12 * i + ((j + 1) % 12);
      if (i) indices.push(n - 12, n, k, k, k - 12, n - 12);
      if (i === 0 || i === sections.length - 1) indices.push(i * 12, k, n);
    });
  });
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
function Rim({ speed, side, z }: { speed: number; side: number; z: number }) {
  const rim = useRef<T.Group>(null);
  useFrame((_, dt) => {
    if (speed > 0)
      rim.current!.rotation.x -= ((speed / 3.6) * Math.min(0.1, dt)) / 0.344;
  });
  return (
    <group position={[side * 0.87, 0.345, z]} ref={rim}>
      <mesh rotation-z={Math.PI / 2} castShadow>
        <cylinderGeometry args={[0.345, 0.345, 0.246, 44]} />
        <meshStandardMaterial color="#14191e" roughness={0.9} />
      </mesh>
      <group position-x={side * 0.125} rotation-y={Math.PI / 2}>
        <mesh>
          <ringGeometry args={[0.18, 0.245, 48]} />
          <meshStandardMaterial color="#333c46" side={2} />
        </mesh>
        <mesh>
          <ringGeometry args={[0.221, 0.239, 48]} />
          <meshStandardMaterial color="#c6d2de" side={2} metalness={0.45} />
        </mesh>
        {Array.from({ length: 7 }, (_, i) => (
          <group key={i} rotation-z={(i * 2 * Math.PI) / 7}>
            <Block
              at={[0.095, 0, 0]}
              size={[0.24, 0.042, 0.015]}
              color="#a1b4c5"
            />
          </group>
        ))}
      </group>
    </group>
  );
}
function Car({ speed }: { speed: number }) {
  const body = useMemo(
    () =>
      shell([
        [-2.18, 0.74, 0.255, 0.69],
        [-2.1, 0.862, 0.18, 0.8],
        [-1.91, 0.93, 0.172, 0.87],
        [-1.4, 0.965, 0.172, 0.948],
        [-0.87, 0.942, 0.172, 1],
        [-0.08, 0.916, 0.172, 1.04],
        [0.85, 0.934, 0.172, 1.058],
        [1.32, 0.977, 0.17, 1.067],
        [1.7, 0.964, 0.18, 1.046],
        [1.94, 0.939, 0.205, 1.027],
        [2.096, 0.89, 0.216, 0.985],
        [2.16, 0.792, 0.275, 0.93],
      ]),
    [],
  );
  const glass = useMemo(
    () =>
      shell([
        [-1.32, 0.82, 0.9, 0.98],
        [-0.92, 0.84, 0.926, 1.18],
        [-0.49, 0.806, 0.924, 1.423],
        [-0.27, 0.797, 0.912, 1.492],
        [0.08, 0.79, 0.91, 1.523],
        [0.54, 0.8, 0.928, 1.515],
        [0.85, 0.81, 0.93, 1.483],
        [1.05, 0.823, 0.936, 1.41],
        [1.59, 0.86, 0.915, 1.12],
        [1.8, 0.835, 0.91, 1.01],
      ]),
    [],
  );
  const paint = "#d4e2ef";
  const trim = "#15212d";
  return (
    <group>
      <mesh geometry={body} castShadow>
        <meshPhysicalMaterial
          color={paint}
          roughness={0.23}
          metalness={0.44}
          clearcoat={1}
          side={2}
        />
      </mesh>
      <mesh geometry={glass} castShadow>
        <meshPhysicalMaterial
          color="#122739"
          roughness={0.16}
          metalness={0.27}
          clearcoat={0.65}
          side={2}
        />
      </mesh>
      <Block
        at={[0, 1.477, 0.911]}
        size={[1.34, 0.046, 0.13]}
        color={trim}
        angle={0.29}
      />
      <Block at={[0, 1.45, 0.985]} size={[0.8, 0.022, 0.025]} color="#cc2330" />
      <Block at={[0, 0.275, 2.116]} size={[1.63, 0.179, 0.075]} color={trim} />
      <Block
        at={[0, 0.86, 2.154]}
        size={[1.615, 0.118, 0.043]}
        color="#440e17"
      />
      <Block at={[0, 0.57, 2.16]} size={[0.57, 0.165, 0.02]} color="#202b37" />
      <Block at={[0, 0.57, 2.175]} size={[0.44, 0.09, 0.012]} color="#becdda" />
      <Block at={[0, 0.95, 2.118]} size={[1.65, 0.045, 0.135]} color={trim} />
      <mesh position={[0, 0.874, 2.182]}>
        <boxGeometry args={[1.575, 0.018, 0.01]} />
        <meshBasicMaterial color="#ff6565" />
      </mesh>
      {[-1, 1].map((side) => (
        <group key={side}>
          <Rim side={side} speed={speed} z={-1.395} />
          <Rim side={side} speed={speed} z={1.34} />
          <Block
            at={[side * 0.931, 0.24, 0]}
            size={[0.05, 0.086, 2.05]}
            color={trim}
          />
          <Block
            at={[side * 0.929, 1.031, -0.782]}
            size={[0.24, 0.065, 0.12]}
            color={trim}
          />
          <Block
            at={[side * 1.012, 1.085, -0.792]}
            size={[0.162, 0.096, 0.164]}
            color={paint}
          />
          <Block
            at={[side * 0.828, 1.205, 0.227]}
            size={[0.036, 0.405, 0.094]}
            color={trim}
            angle={-0.1}
          />
          <Block
            at={[side * 0.936, 0.863, 0.032]}
            size={[0.022, 0.03, 0.154]}
            color={trim}
          />
          <Block
            at={[side * 0.957, 0.86, 0.982]}
            size={[0.022, 0.03, 0.154]}
            color={trim}
          />
          <group
            position={[side * 0.722, 0.858, 2.15]}
            rotation-y={side * 0.119}
          >
            <Block at={[0, 0, 0]} size={[0.319, 0.125, 0.06]} color="#370d1a" />
            <mesh position={[0, 0.014, 0.036]}>
              <boxGeometry args={[0.302, 0.049, 0.022]} />
              <meshBasicMaterial color="#ff3532" />
            </mesh>
            <mesh position={[side * 0.129, -0.018, 0.037]}>
              <boxGeometry args={[0.04, 0.077, 0.022]} />
              <meshBasicMaterial color="#ff4535" />
            </mesh>
          </group>
          <Block
            at={[side * 0.65, 0.304, 2.163]}
            size={[0.255, 0.03, 0.015]}
            color="#a91c2a"
          />
          <group position={[side * 0.739, 1.246, 1.307]}>
            <Block
              at={[0, 0, 0]}
              size={[0.079, 0.069, 1.015]}
              color={paint}
              angle={0.48}
            />
          </group>
        </group>
      ))}
      <mesh
        rotation-x={-Math.PI / 2}
        position={[0, 0.014, 0]}
        scale={[1.16, 2.39, 1]}
      >
        <circleGeometry args={[1, 48]} />
        <meshBasicMaterial color="#06111d" transparent opacity={0.62} />
      </mesh>
    </group>
  );
}
function Studio() {
  const { gl, scene } = useThree();
  React.useEffect(() => {
    const env = new RoomEnvironment();
    const pm = new T.PMREMGenerator(gl);
    const texture = pm.fromScene(env, 0.04);
    scene.environment = texture.texture;
    scene.environmentIntensity = 0.65;
    pm.dispose();
    env.dispose();
    return () => {
      scene.environment = null;
      texture.dispose();
    };
  }, [gl, scene]);
  return null;
}
function Sky() {
  const tex = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1800;
    canvas.height = 800;
    const ctx = canvas.getContext("2d")!;
    const sky = ctx.createLinearGradient(0, 0, 0, 430);
    sky.addColorStop(0, "#7baade");
    sky.addColorStop(0.68, "#c4dff1");
    sky.addColorStop(1, "#fffaea");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 1800, 800);
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = ["#bbcedd", "#a6bdc9", "#90acb0"][i];
      ctx.beginPath();
      ctx.moveTo(0, 800);
      for (let x = 0; x <= 1800; x += 4) {
        const y =
          359 +
          i * 20 +
          Math.sin(x / 115 + i) * 19 +
          Math.sin(x / 41 + i) * 9 +
          Math.sin(x / 11) * 2 +
          Math.sin(x / 4) * 1.9;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(1800, 800);
      ctx.fill();
    }
    const t = new T.CanvasTexture(canvas);
    t.colorSpace = T.SRGBColorSpace;
    return t;
  }, []);
  return (
    <mesh position={[0, 0, -71]}>
      <planeGeometry args={[220, 98]} />
      <meshBasicMaterial map={tex} fog={false} />
    </mesh>
  );
}
export type Band = { s: Probe; d: number; color: string };
function Echo({ s, d, color }: Band) {
  const arc = useRef<T.Group>(null);
  const radius = useRef(d);
  useFrame((_, dt) => {
    radius.current = T.MathUtils.damp(radius.current, d, 23, dt);
    arc.current!.scale.setScalar(radius.current);
  });
  const width = (s.beam * Math.PI) / 180;
  return (
    <group position={[s.x, 0.05, s.z]} rotation-y={(-s.yaw * Math.PI) / 180}>
      <group ref={arc}>
        <mesh rotation-x={-Math.PI / 2} position-y={-0.02}>
          <ringGeometry
            args={[
              Math.max(0.05, 1 - 0.095 / d),
              1 + 0.042 / d,
              48,
              1,
              Math.PI / 2 - width / 2,
              width,
            ]}
          />
          <meshBasicMaterial color="#071d2d" side={2} />
        </mesh>
        <mesh rotation-y={Math.PI - width / 2}>
          <cylinderGeometry args={[1, 1, 0.27, 48, 1, true, 0, width]} />
          <meshBasicMaterial
            color={color}
            side={2}
            transparent
            opacity={0.61}
            depthWrite={false}
          />
        </mesh>
        <mesh position={[0, 0.01, -0.5]}>
          <boxGeometry args={[0.014, 0.01, 1]} />
          <meshBasicMaterial color="#fff" />
        </mesh>
        {[0.36, 1].map((opacity, i) => (
          <mesh key={i} rotation-x={-Math.PI / 2}>
            <ringGeometry
              args={[
                i ? Math.max(0.1, 1 - 0.07 / d) : 0,
                1,
                48,
                1,
                Math.PI / 2 - width / 2,
                width,
              ]}
            />
            <meshBasicMaterial
              color={color}
              transparent
              opacity={opacity}
              depthWrite={false}
              side={2}
            />
          </mesh>
        ))}
      </group>
    </group>
  );
}
function Camera({ bands }: { bands: Band[] }) {
  const lift = useRef(0),
    target = useRef(-2.82),
    lastSeen = useRef(-2);
  useFrame(({ camera, clock }, dt) => {
    const t = clock.elapsedTime;
    if (bands.length) lastSeen.current = t;
    const front = bands.some((b) => b.s.sector === "front"),
      rear = bands.some((b) => b.s.sector === "rear");
    lift.current = T.MathUtils.damp(
      lift.current,
      t - lastSeen.current < 0.9 ? 1 : 0,
      6,
      dt,
    );
    const f = lift.current;
    const z = front
      ? rear
        ? 0
        : -1.04
      : rear
        ? 1.04
        : t - lastSeen.current < 0.9
          ? target.current
          : -2.82;
    target.current = T.MathUtils.damp(target.current, z, 6, dt);
    camera.position.set(
      1.58 - f * 1.56,
      3.05 + f * 6.2,
      (1 - f) * 6.91 + f * (target.current + 1.05),
    );
    camera.lookAt(0, 0.56 - f * 0.38, target.current);
  });
  return null;
}
function Road({ speed }: { speed: number }) {
  const asphalt = useMemo(() => {
    const pixels = new Uint8Array(512 * 512 * 4);
    for (let n = 0; n < pixels.length; n += 4) {
      const shade = 85 + Math.random() * 100;
      pixels.set([shade, shade, shade, 255], n);
    }
    const texture = new T.DataTexture(pixels, 512, 512);
    texture.wrapS = texture.wrapT = T.RepeatWrapping;
    texture.repeat.set(3, 220 / 6);
    texture.generateMipmaps = true;
    texture.minFilter = T.LinearMipMapLinearFilter;
    texture.needsUpdate = true;
    return texture;
  }, []);
  const lines = useRef<T.Group>(null);
  useFrame((_, dt) => {
    lines.current!.position.z = roadOffset(
      lines.current!.position.z,
      speed,
      dt,
    );
    asphalt.offset.y = lines.current!.position.z / 6;
  });
  return (
    <>
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[12.25, 220]} />
        <meshStandardMaterial color="#70808f" map={asphalt} />
      </mesh>
      {[-1, 1].map((side) => (
        <group key={side}>
          <Block
            at={[side * 6, 0.55, 0]}
            size={[0.11, 0.2, 190]}
            color="#b8c2c2"
          />
          <Block
            at={[side * 26.4, -0.13, 0]}
            size={[41, 0.22, 200]}
            color="#92ab83"
          />
          <Block
            at={[side * 5.6, 0.005, 0]}
            size={[0.09, 0.012, 200]}
            color="#eef4fa"
          />
          <Block
            at={[side * 6, 0.08, 0]}
            size={[0.25, 0.16, 190]}
            color="#43555c"
          />
        </group>
      ))}
      <group ref={lines}>
        {Array.from({ length: 19 }, (_, i) =>
          [-1, 1].map((a) => (
            <group key={i + "-" + a}>
              <Block
                at={[a * 1.85, 0.01, 9 - 6 * i]}
                size={[0.095, 0.01, 2.6]}
                color="#f8f9fc"
              />
              <Block
                at={[a * 5.93, 0.6, 9 - 6 * i]}
                size={[0.13, 0.055, 0.11]}
                color="#ffad37"
              />
              <Block
                at={[a * 6, 0.3, 9 - 6 * i]}
                size={[0.08, 0.5, 0.08]}
                color="#92a3a6"
              />
            </group>
          )),
        )}
      </group>
    </>
  );
}
const gl = !!document.createElement("canvas").getContext("webgl2");
export function Scene({
  view,
  fov,
  speed,
  bands,
  low,
  visible,
}: {
  speed: number;
  bands: Band[];
  view: string;
  fov: number;
  low: boolean;
  visible: boolean;
}) {
  return gl ? (
    <Canvas
      frameloop={visible ? "always" : "never"}
      dpr={low ? 1 : [1, 1.5]}
      shadows={!low}
      camera={{ position: [1.58, 3.05, 6.91], fov, near: 0.1, far: 130 }}
      onCreated={({ camera }) => camera.lookAt(0, 0.35, -2.1)}
    >
      <color attach="background" args={["#cde1eb"]} />
      <fog attach="fog" args={["#d4e3ec", 11, 61]} />
      <hemisphereLight args={["#e6f7ff", "#758998", 1.55]} />
      <directionalLight
        position={[-6, 9, 4]}
        intensity={2.3}
        castShadow={!low}
        shadow-mapSize={[1024, 1024]}
      />
      {view === "Exterior" ? (
        <Camera bands={bands} />
      ) : (
        <View top={view === "Sensors"} />
      )}
      {!low && <Studio />}
      <Sky />
      <Road speed={speed} />
      {view !== "Driver" && <Car speed={speed} />}
      {bands.map((b) => (
        <Echo key={b.s.id} {...b} />
      ))}
    </Canvas>
  ) : (
    <p>WebGL unavailable · see numeric ranges below</p>
  );
}

function View({ top }: { top: boolean }) {
  useFrame(({ camera }) => {
    if (top) {
      camera.position.set(0, 13, 0.01);
      camera.lookAt(0, 0, 0);
    } else {
      camera.position.set(0.33, 1.55, 0.18);
      camera.lookAt(0.33, 0.35, -7);
    }
  });
  return null;
}
