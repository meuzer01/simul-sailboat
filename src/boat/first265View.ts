/**
 * Vue 3D du Bénéteau First 265 (lot « Voilier ») : coque, pont, rouf, cockpit,
 * gréement, quille, safran et barre franche, GV et génois sur enrouleur
 * déformables, penons, écoutes, girouette de tête de mât.
 *
 * La vue ne fait que LIRE : BoatState (position, cap, gîte, angles de voile, barre),
 * BoatTelemetry (vent apparent, faseyement, penons) et BoatControls (écoutes,
 * enrouleur, réglages avancés). Tout est dérivé de FIRST_265.geometry.
 */
import * as THREE from 'three';
import type {
  BoatControls,
  BoatGeometry,
  BoatSpecs,
  BoatState,
  BoatTelemetry,
  BoatView,
  FrameInfo,
  RenderContext,
  SailId,
  TelltaleReading,
} from '@/contracts';
import type { ReefBand } from '@/contracts';
import { DEFAULT_ADVANCED_CONTROLS, MAIN_LOWERED, MAIN_REEF_COUNT, reefBandAt, reefedMainPlanform } from '@/contracts';
import { bearingToThreeYaw, worldToThree } from '@/core/frame';
import { clamp, degToRad } from '@/core/units';
import type { SimOptions } from '@/sim/state';
import { b3, fromBoat } from './coords';
import { buildFoilGeometry } from './foils';
import {
  COCKPIT,
  buildCoachroofGeometry,
  buildDeckGeometry,
  buildHullGeometry,
  deckZ,
  halfBeamAt,
  roofTopZ,
  sheerAt,
  sToX,
} from './hullShape';
import { createMaterials, type BoatMaterials } from './materials';
import { targetFillSide, type SailTrim } from './sailShape';
import { SailView } from './sailView';
import { SpinnakerView } from './spinnakerView';

/** Points d'accroche nommés, pour que l'UI/la pédagogie puissent montrer un réglage à l'écran. */
export type BoatAnchorName = 'mainSheet' | 'jibSheet' | 'jibFurler' | 'traveller' | 'vang' | 'cunningham' | 'tiller' | 'windex';

const UP = new THREE.Vector3(0, 1, 0);
/** Nombre de points d'une bande de ris dessinée sur la GV. */
const REEF_LINE_POINTS = 14;

/** Lissage exponentiel indépendant de la cadence d'image. */
const smooth = (current: number, target: number, dt: number, tau: number): number =>
  current + (target - current) * (1 - Math.exp(-dt / tau));

export class First265View implements BoatView {
  readonly object = new THREE.Group();
  /** Points d'accroche (repère local du bateau), mis à jour à chaque image. */
  readonly anchors: Record<BoatAnchorName, THREE.Object3D>;

  private readonly heelGroup = new THREE.Group();
  private readonly boomPivot = new THREE.Group();
  private readonly rudderPivot = new THREE.Group();
  private readonly windex = new THREE.Group();
  private readonly travellerCar: THREE.Mesh;
  private readonly furlRoll: THREE.Mesh;
  private readonly vang: THREE.Mesh;
  private readonly mainSheet: THREE.Line;
  private readonly jibSheets: [THREE.Line, THREE.Line];
  private readonly cunningham: THREE.Line;
  /** Toile de ris ferlée sur la bôme, et ses garcettes. */
  private readonly reefBundle = new THREE.Group();
  private readonly reefRoll: THREE.Mesh;
  private readonly reefTies: THREE.Mesh[] = [];
  /** Bandes de ris encore disponibles, dessinées sur la toile (une ligne par face). */
  private readonly reefLines: THREE.Line[] = [];
  /** Niveau de ris affiché (lissé : la GV descend progressivement). */
  private reefShown = 0;
  private reefPlanformKey = -1;
  private sails!: Record<SailId, SailView>;
  /** Créé au premier envoi : les voiliers du trafic n'en portent pas. */
  private spinnaker: SpinnakerView | null = null;
  private readonly mat: BoatMaterials = createMaterials();
  private g!: BoatGeometry;
  private showTelltales = true;
  private advancedEnabled = false;

  // États lissés pour l'affichage.
  private side: Record<SailId, number> = { main: 1, jib: 1 };
  private luffing: Record<SailId, number> = { main: 0, jib: 0 };
  private readings: Record<SailId, TelltaleReading> = {
    main: { windward: 0, leeward: 0 },
    jib: { windward: 0, leeward: 0 },
  };
  private windexAngle = 0;
  private time = 0;
  private readonly trims: Record<SailId, SailTrim> = {
    main: { angle: 0, side: 1, camber: 0.1, draftPosition: 0.45, twist: 0, luffing: 0, furl: 0, time: 0 },
    jib: { angle: 0, side: 1, camber: 0.1, draftPosition: 0.38, twist: 0, luffing: 0, furl: 0, time: 0 },
  };
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly v3 = new THREE.Vector3();

  /**
   * @param look variantes d'aspect (voiliers du trafic) : couleur de coque, nom de l'objet.
   */
  constructor(private readonly look: { hullColor?: number; name?: string } = {}) {
    const anchor = (name: string): THREE.Object3D => {
      const o = new THREE.Object3D();
      o.name = `anchor:${name}`;
      this.heelGroup.add(o);
      return o;
    };
    this.anchors = {
      mainSheet: anchor('mainSheet'),
      jibSheet: anchor('jibSheet'),
      jibFurler: anchor('jibFurler'),
      traveller: anchor('traveller'),
      vang: anchor('vang'),
      cunningham: anchor('cunningham'),
      tiller: anchor('tiller'),
      windex: anchor('windex'),
    };
    this.travellerCar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.1), this.mat.darkMetal);
    this.furlRoll = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 10, 1, false), this.mat.furled);
    this.vang = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1, 8), this.mat.darkMetal);
    this.mainSheet = dynamicLine(4, this.mat.mainSheet);
    this.jibSheets = [dynamicLine(12, this.mat.jibSheet), dynamicLine(12, this.mat.jibSheet)];
    this.cunningham = dynamicLine(2, this.mat.control);
    this.reefRoll = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 12).rotateX(Math.PI / 2), this.mat.reefCloth);
    this.reefBundle.add(this.reefRoll);
    for (let i = 0; i < 5; i++) {
      const tie = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 4, 12), this.mat.reefTie);
      this.reefTies.push(tie);
      this.reefBundle.add(tie);
    }
    for (let i = 0; i < MAIN_REEF_COUNT * 2; i++) this.reefLines.push(dynamicLine(REEF_LINE_POINTS, this.mat.reefBand));
  }

  attach({ scene }: RenderContext, specs: BoatSpecs): void {
    this.g = specs.geometry;
    this.buildHull();
    this.buildAppendages();
    this.buildRig();
    this.buildDeckGear();
    this.sails = {
      main: new SailView(this.g.sails.main, {
        uvStrip: false,
        telltales: [
          { u: 0.3, v: 0.5, kind: 'pair' },
          { u: 1, v: 0.27, kind: 'leech' },
          { u: 1, v: 0.52, kind: 'leech' },
          { u: 1, v: 0.77, kind: 'leech' },
        ],
      }),
      jib: new SailView(this.g.sails.jib, {
        uvStrip: true,
        telltales: [
          { u: 0.13, v: 0.25, kind: 'pair' },
          { u: 0.13, v: 0.5, kind: 'pair' },
          { u: 0.13, v: 0.75, kind: 'pair' },
        ],
      }),
    };
    this.heelGroup.add(this.sails.main.group, this.sails.jib.group);
    this.heelGroup.add(this.mainSheet, ...this.jibSheets, this.cunningham, ...this.reefLines);
    this.object.add(this.heelGroup);
    this.object.name = this.look.name ?? 'First 265';
    if (this.look.hullColor !== undefined) this.mat.hull.color.setHex(this.look.hullColor);
    // Coque, gréement et voiles projettent leur ombre (reçue sur l'eau par src/fx/waterContact.ts).
    this.object.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
    scene.add(this.object);
  }

  /** Options d'affichage (penons, réglages avancés). */
  setOptions(options: Readonly<SimOptions>): void {
    this.showTelltales = options.showTelltales;
    this.advancedEnabled = options.advancedControls;
  }

  update(boat: Readonly<BoatState>, telemetry: Readonly<BoatTelemetry>, controls: Readonly<BoatControls>, frame: FrameInfo): void {
    const dt = clamp(frame.frameDt, 0, 0.1);
    this.time = frame.simTime;

    // Position, cap, gîte (autour de l'axe longitudinal, à la flottaison).
    const p = worldToThree(boat.position);
    this.object.position.set(p.x, p.y, p.z);
    this.object.rotation.y = bearingToThreeYaw(boat.heading);
    this.heelGroup.rotation.z = -boat.heel;

    // Safran et barre : angle + = le bateau tourne vers tribord, la barre part à bâbord.
    this.rudderPivot.rotation.y = boat.rudderAngle;

    const sails = controls.sails;
    const adv = sails.advanced ?? DEFAULT_ADVANCED_CONTROLS;
    const awa = telemetry.apparentWindAngle;
    const windy = telemetry.apparentWindSpeed > 0.3;

    // Girouette de tête de mât : la flèche pointe d'où vient le vent apparent.
    if (windy) this.windexAngle = smoothAngle(this.windexAngle, -awa, dt, 0.25);
    this.windex.rotation.y = this.windexAngle;

    for (const id of ['main', 'jib'] as const) {
      const st = telemetry.sails[id];
      const angle = boat.sailAngles[id];
      if (windy) this.side[id] = smooth(this.side[id], targetFillSide(awa, angle), dt, 0.35);
      this.luffing[id] = smooth(this.luffing[id], windy ? st.luffing : 0.15, dt, 0.2);
      this.readings[id].windward = smooth(this.readings[id].windward, st.telltales.windward, dt, 0.25);
      this.readings[id].leeward = smooth(this.readings[id].leeward, st.telltales.leeward, dt, 0.25);
      const trim = this.trims[id];
      trim.angle = angle;
      trim.side = this.side[id];
      // Déchirée : les lambeaux battent toujours.
      const torn = (this.sails[id].mesh.material as THREE.Material).userData.uTorn as { value: number };
      torn.value = boat.tornSails?.[id] ? Math.min(1, torn.value + 0.04) : 0;
      trim.luffing = Math.max(this.luffing[id], 0.7 * torn.value);
      trim.time = this.time;
    }

    // Forme des voiles : plus on choque, plus la voile se creuse et vrille.
    this.updateReefPlanform(sails.mainReef ?? 0, dt);
    const main = this.trims.main;
    main.camber = 0.075 + 0.055 * sails.mainSheet - 0.025 * adv.cunningham;
    main.draftPosition = this.g.sails.main.draftPosition - 0.08 * adv.cunningham;
    main.twist = degToRad(3 + 17 * sails.mainSheet * (1 - 0.75 * adv.vang));
    const jib = this.trims.jib;
    jib.furl = clamp(sails.jibFurl, 0, 1) * 0.97;
    jib.camber = 0.09 + 0.05 * sails.jibSheet + 0.03 * jib.furl;
    jib.draftPosition = this.g.sails.jib.draftPosition;
    jib.twist = degToRad(4 + 14 * sails.jibSheet);

    this.sails.main.update(main, this.readings.main, this.showTelltales);
    this.sails.jib.update(jib, this.readings.jib, this.showTelltales && jib.furl < 0.9);
    this.sails.jib.mesh.visible = jib.furl < 0.96;

    this.updateBoom(boat.sailAngles.main, adv.traveller);
    this.updateReefMarks();
    this.updateFurler(jib.furl);
    this.updateJibSheets();
    this.updateCunningham(adv.cunningham);
    if (boat.spinnaker && !this.spinnaker) {
      this.spinnaker = new SpinnakerView(this.g);
      this.heelGroup.add(this.spinnaker.group);
    }
    this.spinnaker?.update(boat.spinnaker, this.time);
  }

  dispose(): void {
    this.object.removeFromParent();
    this.object.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Line) o.geometry.dispose();
    });
    Object.values(this.mat).forEach((m) => m.dispose());
    this.spinnaker?.dispose();
    if (this.sails) Object.values(this.sails).forEach((s) => s.dispose());
  }

  // -------------------------------------------------------------------------
  // Mise à jour des pièces mobiles
  // -------------------------------------------------------------------------

  private updateBoom(angle: number, traveller: number): void {
    const g = this.g;
    this.boomPivot.rotation.y = angle;
    const boomPoint = (d: number, dz: number, out: THREE.Vector3): THREE.Vector3 =>
      b3(g.boom.gooseneck.x - d * Math.cos(angle), d * Math.sin(angle), g.boom.gooseneck.z + dz, out);

    // Écoute de GV : de la bôme au chariot (palan à deux brins).
    const car = this.v2;
    fromBoat(g.traveller.centre, car);
    car.x += clamp(traveller, -1, 1) * g.traveller.halfTrack;
    this.travellerCar.position.copy(car);
    this.anchors.traveller.position.copy(car);
    const top = boomPoint(g.boom.sheetBoomPoint, -0.07, this.v1);
    setLine(this.mainSheet, [top, car, this.v3.copy(top).setX(top.x + 0.05), car.clone().setX(car.x + 0.05)]);
    this.anchors.mainSheet.position.copy(top);

    // Hale-bas rigide : de la bôme au pied de mât (le pied est sur l'axe de rotation).
    const vangTop = boomPoint(g.boom.vangBoomPoint, -0.06, this.v1);
    const vangBase = b3(g.mast.step.x - 0.05, 0, g.mast.step.z + 0.18, this.v3);
    setRod(this.vang, vangBase, vangTop);
    this.anchors.vang.position.copy(vangTop);
  }

  /** GV arisée : la tête descend en douceur jusqu'au ris demandé. */
  private updateReefPlanform(reef: number, dt: number): void {
    const target = clamp(Math.round(reef), 0, MAIN_LOWERED);
    this.reefShown = Math.abs(target - this.reefShown) < 0.002 ? target : smooth(this.reefShown, target, dt, 0.45);
    // GV affalée : plus de toile visible (ni penons), tout est ferlé sur la bôme.
    this.sails.main.group.visible = this.reefShown < MAIN_LOWERED - 0.04;
    if (Math.abs(this.reefShown - this.reefPlanformKey) < 1e-4) return;
    this.reefPlanformKey = this.reefShown;
    this.sails.main.planform = reefedMainPlanform(this.g.sails.main, this.shownBand());
  }

  /**
   * Bande équivalente au niveau affiché : entre le 3e ris et l'affalage, la tête
   * continue de descendre jusqu'au vit-de-mulet.
   */
  private shownBand(): ReefBand {
    const g = this.g;
    const band = reefBandAt(g.mainReefs, Math.min(this.reefShown, MAIN_REEF_COUNT));
    const t = clamp(this.reefShown - MAIN_REEF_COUNT, 0, 1);
    if (t <= 0) return band;
    const luff = g.sails.main.head.z - g.sails.main.tack.z;
    return { luffDrop: band.luffDrop + (luff - 0.05 - band.luffDrop) * t, footRatio: band.footRatio };
  }

  /**
   * Toile ferlée sur la bôme (d'autant plus grosse que le ris est profond) et
   * bandes de ris restantes dessinées sur la GV.
   */
  private updateReefMarks(): void {
    const g = this.g;
    const drop = this.shownBand().luffDrop;
    // Ferlage : rouleau posé sur la bôme, du mât au point d'écoute d'origine.
    this.reefBundle.visible = drop > 0.03;
    if (this.reefBundle.visible) {
      const len = g.boom.length - 0.25;
      const r = 0.03 + 0.032 * Math.sqrt(drop);
      this.reefRoll.scale.set(r * 1.15, r, len);
      this.reefRoll.position.set(0, 0.045 + r * 0.85, 0.12 + len / 2);
      this.reefTies.forEach((t, i) => {
        t.scale.set(r * 1.2 + 0.006, r * 1.05 + 0.006, 1);
        t.position.set(0, 0.045 + r * 0.85, 0.35 + ((len - 0.4) * i) / (this.reefTies.length - 1));
      });
    }

    // Bandes de ris au-dessus du ris pris : renforts horizontaux sur les deux faces.
    const full = g.sails.main;
    const luffNow = full.head.z - full.tack.z - drop;
    const trim = this.trims.main;
    let n = 0;
    for (const b of g.mainReefs) {
      const h = b.luffDrop - drop;
      if (h < 0.15) continue;
      const vLuff = h / luffNow;
      const vLeech = Math.min(0.95, vLuff * 1.12);
      for (const side of [1, -1]) {
        const line = this.reefLines[n++]!;
        line.visible = true;
        const attr = line.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < REEF_LINE_POINTS; i++) {
          const u = i / (REEF_LINE_POINTS - 1);
          this.sails.main.offsetPoint(trim, u, vLuff + (vLeech - vLuff) * u, side * 0.012, this.v3);
          attr.setXYZ(i, this.v3.x, this.v3.y, this.v3.z);
        }
        attr.needsUpdate = true;
      }
    }
    for (; n < this.reefLines.length; n++) this.reefLines[n]!.visible = false;
  }

  private updateFurler(furl: number): void {
    const g = this.g.sails.jib;
    const a = fromBoat(g.tack, this.v1);
    const b = fromBoat(g.head, this.v2);
    setRod(this.furlRoll, a, b);
    const r = 0.022 + 0.07 * furl;
    this.furlRoll.scale.x = r;
    this.furlRoll.scale.z = r;
    this.anchors.jibFurler.position.copy(a);
  }

  private updateJibSheets(): void {
    const g = this.g;
    const clew = this.sails.jib.point(this.trims.jib, 1, 0, this.v1);
    // Côté de l'écoute « au travail » : celui où se trouve le point d'écoute.
    const loaded = clew.x >= 0 ? 1 : -1;
    for (const [i, side] of [[0, 1], [1, -1]] as const) {
      const lead = b3(g.jibSheetLead.x, side * g.jibSheetLead.y, g.jibSheetLead.z, new THREE.Vector3());
      const winchS = 1.85;
      const winch = b3(sToX(winchS), side * (COCKPIT.halfWidth + 0.16), sheerAt(winchS) + 0.16, new THREE.Vector3());
      const pts: THREE.Vector3[] = [];
      const n = 8;
      // Écoute au vent : mou, elle pend ; sous le vent : tendue.
      const sag = side === loaded ? 0 : 0.45;
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const pt = new THREE.Vector3().lerpVectors(clew, lead, t);
        pt.y -= sag * Math.sin(Math.PI * t);
        pts.push(pt);
      }
      pts.push(lead.clone(), winch);
      while (pts.length < 12) pts.push(winch.clone());
      setLine(this.jibSheets[i], pts);
      if (side === loaded) this.anchors.jibSheet.position.copy(lead);
    }
  }

  private updateCunningham(tension: number): void {
    const g = this.g;
    this.cunningham.visible = this.advancedEnabled;
    const cringle = b3(g.sails.main.tack.x, 0, g.sails.main.tack.z + g.cunninghamHeight * (1 - 0.3 * tension), this.v1);
    const deck = b3(g.mast.step.x + 0.05, 0.08, g.mast.step.z + 0.05, this.v2);
    setLine(this.cunningham, [cringle, deck]);
    this.anchors.cunningham.position.copy(cringle);
  }

  // -------------------------------------------------------------------------
  // Construction des pièces fixes
  // -------------------------------------------------------------------------

  private buildHull(): void {
    const hull = new THREE.Mesh(buildHullGeometry(), this.mat.hull);
    const deck = new THREE.Mesh(buildDeckGeometry(), this.mat.deck);
    const { roof, windows } = buildCoachroofGeometry();
    this.heelGroup.add(hull, deck, new THREE.Mesh(roof, this.mat.roof), new THREE.Mesh(windows, this.mat.glass));

    // Cockpit : plancher, hiloires, bancs, cloison de descente.
    const c = COCKPIT;
    const deckAt = (s: number): number => deckZ(s, c.halfWidth);
    const floorZ = c.floorZ - 0.12;
    const add = (m: THREE.Mesh): void => void this.heelGroup.add(m);
    add(boxMesh(sToX(c.sAft), sToX(c.sFwd), -c.halfWidth, c.halfWidth, floorZ - 0.04, floorZ, this.mat.deck));
    for (const side of [-1, 1]) {
      const y0 = side * c.halfWidth;
      add(boxMesh(sToX(c.sAft), sToX(c.sFwd), y0 - 0.02, y0 + 0.02, floorZ, deckAt(1.5) + 0.14, this.mat.roof));
      const yb = side * (c.halfWidth - 0.42);
      add(boxMesh(sToX(0.95), sToX(c.sFwd), Math.min(yb, y0), Math.max(yb, y0), floorZ, floorZ + 0.36, this.mat.roof));
    }
    add(boxMesh(sToX(c.sAft) - 0.02, sToX(c.sAft) + 0.02, -c.halfWidth, c.halfWidth, floorZ, deckAt(c.sAft), this.mat.roof));
    const fwdTop = roofTopZ(c.sFwd + 0.01) - 0.04;
    add(boxMesh(sToX(c.sFwd) - 0.02, sToX(c.sFwd) + 0.02, -c.halfWidth, c.halfWidth, floorZ, fwdTop, this.mat.roof));
    // Descente (capot sombre) et panneau de pont avant.
    add(boxMesh(sToX(c.sFwd) + 0.01, sToX(c.sFwd) + 0.03, -0.3, 0.3, floorZ + 0.3, fwdTop - 0.05, this.mat.black));
    add(boxMesh(sToX(2.6), sToX(3.4), -0.33, 0.33, fwdTop - 0.02, fwdTop + 0.06, this.mat.roof));
    add(boxMesh(sToX(5.9), sToX(6.4), -0.25, 0.25, deckZ(6.1, 0), deckZ(6.1, 0) + 0.07, this.mat.glass));
    // Mains courantes sur le rouf.
    for (const side of [-1, 1]) {
      add(boxMesh(sToX(2.9), sToX(4.9), side * 0.62 - 0.015, side * 0.62 + 0.015, roofTopZ(3.9) - 0.04, roofTopZ(3.9) + 0.03, this.mat.wood));
    }
    // Rail de chariot de GV en travers du cockpit.
    const tr = this.g.traveller;
    add(boxMesh(tr.centre.x - 0.03, tr.centre.x + 0.03, -tr.halfTrack - 0.05, tr.halfTrack + 0.05, tr.centre.z - 0.05, tr.centre.z - 0.02, this.mat.darkMetal));
    add(boxMesh(tr.centre.x - 0.08, tr.centre.x + 0.08, -tr.halfTrack - 0.05, tr.halfTrack + 0.05, floorZ, tr.centre.z - 0.05, this.mat.roof));
    this.heelGroup.add(this.travellerCar);
  }

  private buildAppendages(): void {
    const g = this.g;
    this.heelGroup.add(new THREE.Mesh(buildFoilGeometry(g.keel), this.mat.antifouling));
    const stock = g.rudder.stockX;
    this.rudderPivot.position.copy(b3(stock, 0, 0));
    this.rudderPivot.add(new THREE.Mesh(buildFoilGeometry(g.rudder, { x: stock, z: 0 }), this.mat.antifouling));
    // Barre franche : de la tête de mèche vers l'avant, dans le cockpit.
    const head = b3(0, 0, sheerAt(stock - g.sternX) + 0.12);
    const end = b3(1.2, 0, sheerAt(stock - g.sternX) + 0.3);
    const tiller = rodMesh(head, end, 0.025, this.mat.wood);
    this.rudderPivot.add(tiller, rodMesh(b3(0, 0, -0.05), head, 0.03, this.mat.darkMetal));
    const tillerAnchor = this.anchors.tiller;
    tillerAnchor.removeFromParent();
    tillerAnchor.position.copy(end);
    this.rudderPivot.add(tillerAnchor);
    this.heelGroup.add(this.rudderPivot);
  }

  private buildRig(): void {
    const g = this.g;
    const m = g.mast;
    const add = (o: THREE.Object3D): void => void this.heelGroup.add(o);

    // Mât : profil ovale 15 × 9 cm, effilé en tête.
    const mastLen = m.top.z - m.step.z;
    const mastGeo = new THREE.CylinderGeometry(0.05, 0.075, mastLen, 12);
    mastGeo.scale(0.62, 1, 1);
    const mast = new THREE.Mesh(mastGeo, this.mat.aluminium);
    mast.position.copy(b3(m.step.x, 0, m.step.z + mastLen / 2));
    add(mast);

    // Barres de flèche poussantes (20° vers l'arrière) et haubans.
    const sweep = degToRad(20);
    const spreaderLen = 0.85;
    const chainS = 4.35;
    for (const side of [-1, 1]) {
      const root = b3(m.step.x, side * 0.04, m.spreaderZ);
      const tip = b3(m.step.x - spreaderLen * Math.sin(sweep), side * spreaderLen * Math.cos(sweep), m.spreaderZ);
      add(rodMesh(root, tip, 0.018, this.mat.aluminium));
      const chain = b3(sToX(chainS), side * (halfBeamAt(chainS) - 0.1), sheerAt(chainS) + 0.03);
      const cap = b3(m.hounds.x, side * 0.04, m.hounds.z - 0.05);
      add(rodMesh(cap, tip, 0.004, this.mat.wire));
      add(rodMesh(tip, chain, 0.004, this.mat.wire));
      const lowerTop = b3(m.step.x, side * 0.04, m.spreaderZ - 0.1);
      add(rodMesh(lowerTop, b3(sToX(chainS + 0.35), side * (halfBeamAt(chainS + 0.35) - 0.12), sheerAt(chainS + 0.35) + 0.03), 0.0035, this.mat.wire));
      add(rodMesh(lowerTop, b3(sToX(chainS - 0.35), side * (halfBeamAt(chainS - 0.35) - 0.1), sheerAt(chainS - 0.35) + 0.03), 0.0035, this.mat.wire));
    }
    // Étai (sous le génois enroulé) et pataras.
    const tackV = fromBoat(g.sails.jib.tack);
    add(rodMesh(fromBoat(m.hounds), tackV, 0.004, this.mat.wire));
    add(rodMesh(fromBoat(m.top), b3(g.sternX + 0.08, 0, sheerAt(0.08) + 0.06), 0.004, this.mat.wire));
    // Tambour d'enrouleur et rouleau de génois.
    add(rodMesh(b3(g.sails.jib.tack.x, 0, deckZ(7.75, 0)), tackV, 0.06, this.mat.darkMetal));
    add(this.furlRoll);

    // Bôme : pivote autour du vit-de-mulet.
    this.boomPivot.position.copy(fromBoat(g.boom.gooseneck));
    const boomGeo = new THREE.BoxGeometry(0.07, 0.13, g.boom.length);
    boomGeo.translate(0, -0.02, g.boom.length / 2);
    this.boomPivot.add(new THREE.Mesh(boomGeo, this.mat.aluminium), this.reefBundle);
    add(this.boomPivot);
    add(this.vang);

    // Girouette (windex) et antenne VHF en tête de mât.
    this.windex.position.copy(fromBoat(m.top)).setY(m.top.z + 0.12);
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.12, 6).rotateX(-Math.PI / 2), this.mat.black);
    arrow.position.z = -0.25;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.5, 4).rotateX(Math.PI / 2), this.mat.black);
    const vane = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.08).rotateY(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff6a00, side: THREE.DoubleSide }));
    vane.position.z = 0.2;
    this.windex.add(arrow, shaft, vane);
    add(this.windex);
    this.anchors.windex.position.copy(this.windex.position);
    const vhfBase = fromBoat(m.top);
    add(rodMesh(vhfBase, vhfBase.clone().add(new THREE.Vector3(0.03, 0.9, 0.05)), 0.004, this.mat.black));
  }

  private buildDeckGear(): void {
    const add = (o: THREE.Object3D): void => void this.heelGroup.add(o);
    // Winches de génois sur les hiloires.
    for (const side of [-1, 1]) {
      const s = 1.85;
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.085, 0.16, 14), this.mat.darkMetal);
      w.position.copy(b3(sToX(s), side * (COCKPIT.halfWidth + 0.16), sheerAt(s) + 0.08));
      add(w);
      const lead = this.g.jibSheetLead;
      const block = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), this.mat.darkMetal);
      block.position.copy(b3(lead.x, side * lead.y, lead.z));
      add(block);
      // Rail de pont pour la poulie de renvoi.
      add(boxMesh(lead.x - 0.4, lead.x + 0.4, side * lead.y - 0.02, side * lead.y + 0.02, lead.z - 0.05, lead.z - 0.02, this.mat.darkMetal));
    }

    // Balcons avant/arrière, chandeliers et filières.
    const posts: number[] = [1.2, 2.4, 3.6, 4.8, 6.0];
    const hTop = 0.6;
    const stanchion = (s: number, side: number): THREE.Vector3 => b3(sToX(s), side * (halfBeamAt(s) - 0.07), sheerAt(s) + hTop);
    for (const side of [-1, 1]) {
      for (const s of posts) {
        const top = stanchion(s, side);
        add(rodMesh(b3(sToX(s), side * (halfBeamAt(s) - 0.07), sheerAt(s)), top, 0.012, this.mat.wire));
      }
      const pts = [b3(sToX(0.25), side * (halfBeamAt(0.25) - 0.07), sheerAt(0.25) + hTop), ...posts.map((s) => stanchion(s, side)), b3(sToX(6.9), side * 0.55, sheerAt(6.9) + hTop)];
      add(tubeMesh(pts, 0.006, this.mat.wire, false));
      // Balcon arrière (pushpit), en coin.
      add(tubeMesh([b3(sToX(0.05), side * 0.45, sheerAt(0.05)), b3(sToX(0.05), side * 0.5, sheerAt(0.05) + hTop), b3(sToX(0.25), side * (halfBeamAt(0.25) - 0.07), sheerAt(0.25) + hTop), b3(sToX(0.7), side * (halfBeamAt(0.7) - 0.07), sheerAt(0.7))], 0.014, this.mat.wire, false));
    }
    // Balcon avant (pulpit).
    add(
      tubeMesh(
        [
          b3(sToX(6.8), -0.62, sheerAt(6.8)),
          b3(sToX(6.9), -0.55, sheerAt(6.9) + hTop),
          b3(sToX(7.6), -0.2, sheerAt(7.6) + hTop),
          b3(sToX(7.75), 0, sheerAt(7.75) + hTop - 0.02),
          b3(sToX(7.6), 0.2, sheerAt(7.6) + hTop),
          b3(sToX(6.9), 0.55, sheerAt(6.9) + hTop),
          b3(sToX(6.8), 0.62, sheerAt(6.8)),
        ],
        0.014,
        this.mat.wire,
        false,
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Aides de construction
// ---------------------------------------------------------------------------

/** Pavé aligné sur les axes du bateau (bornes en repère bateau). */
function boxMesh(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(y1 - y0), Math.abs(z1 - z0), Math.abs(x1 - x0)), mat);
  m.position.copy(b3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
  return m;
}

/** Tige cylindrique entre deux points (repère local Three). */
function rodMesh(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 6), mat);
  setRod(m, a, b);
  return m;
}

/** Place un cylindre de hauteur 1 entre a et b (en conservant son rayon via scale.x/z). */
function setRod(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3): void {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  m.position.copy(a).addScaledVector(d, 0.5);
  if (len > 1e-6) m.quaternion.setFromUnitVectors(UP, d.multiplyScalar(1 / len));
  m.scale.y = len;
}

function tubeMesh(points: THREE.Vector3[], r: number, mat: THREE.Material, closed: boolean): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points, closed, 'centripetal');
  return new THREE.Mesh(new THREE.TubeGeometry(curve, points.length * 8, r, 6, closed), mat);
}

function dynamicLine(n: number, mat: THREE.LineBasicMaterial): THREE.Line {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  const l = new THREE.Line(g, mat);
  l.frustumCulled = false;
  return l;
}

function setLine(line: THREE.Line, pts: ReadonlyArray<THREE.Vector3>): void {
  const attr = line.geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < attr.count; i++) {
    const p = pts[Math.min(i, pts.length - 1)]!;
    attr.setXYZ(i, p.x, p.y, p.z);
  }
  attr.needsUpdate = true;
}

function smoothAngle(current: number, target: number, dt: number, tau: number): number {
  let d = target - current;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return current + d * (1 - Math.exp(-dt / tau));
}
