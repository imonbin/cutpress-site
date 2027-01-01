// アニメーションの一覧。新しいものは下に1行足す（id は data/animations.json の comp と同じ）
import { SliceLogo } from "./SliceLogo";
import { Weeding } from "./Weeding";
import { HeatPress } from "./HeatPress";
import { ShapeBounce } from "./ShapeBounce";
import { SwatchWave } from "./SwatchWave";
import { BladeDraw } from "./BladeDraw";
import { ZoomPattern } from "./ZoomPattern";
import { WorkshopRhythm } from "./WorkshopRhythm";
import { ScrapGather } from "./ScrapGather";
import { LayerStack } from "./LayerStack";
import { ShapeMorph } from "./ShapeMorph";
import { SqueegeeBubbles } from "./SqueegeeBubbles";
import { FoldCut } from "./FoldCut";
import { RollOut } from "./RollOut";
import { HangerRack } from "./HangerRack";
import { TwoAxisCut } from "./TwoAxisCut";
import { PressSection } from "./PressSection";
import { NestingTiles } from "./NestingTiles";
import { ShirtGrid } from "./ShirtGrid";
import { HalftonePunch } from "./HalftonePunch";
import { LightCut } from "./LightCut";
import { TransferTape } from "./TransferTape";
import { ScrapKaleido } from "./ScrapKaleido";
import { MirrorFlip } from "./MirrorFlip";
import { FoldedBand } from "./FoldedBand";
import { SpringStack } from "./SpringStack";
import { OddReflection } from "./OddReflection";
import { ShrinkTrail } from "./ShrinkTrail";
import { CornerFlip } from "./CornerFlip";
import { LiftedGround } from "./LiftedGround";
import { HalfPair } from "./HalfPair";

export const COMPS: { id: string; component: React.FC; frames?: number }[] = [
  { id: "SliceLogo", component: SliceLogo },
  { id: "Weeding", component: Weeding },
  { id: "HeatPress", component: HeatPress },
  { id: "ShapeBounce", component: ShapeBounce },
  { id: "SwatchWave", component: SwatchWave },
  { id: "BladeDraw", component: BladeDraw },
  { id: "ZoomPattern", component: ZoomPattern },
  { id: "WorkshopRhythm", component: WorkshopRhythm },
  { id: "ScrapGather", component: ScrapGather },
  { id: "LayerStack", component: LayerStack },
  { id: "ShapeMorph", component: ShapeMorph },
  { id: "SqueegeeBubbles", component: SqueegeeBubbles },
  { id: "FoldCut", component: FoldCut, frames: 210 },
  { id: "RollOut", component: RollOut, frames: 210 },
  { id: "HangerRack", component: HangerRack, frames: 210 },
  { id: "TwoAxisCut", component: TwoAxisCut, frames: 240 },
  { id: "PressSection", component: PressSection, frames: 240 },
  { id: "NestingTiles", component: NestingTiles, frames: 240 },
  { id: "ShirtGrid", component: ShirtGrid, frames: 240 },
  { id: "HalftonePunch", component: HalftonePunch, frames: 240 },
  { id: "LightCut", component: LightCut, frames: 240 },
  { id: "TransferTape", component: TransferTape, frames: 240 },
  { id: "ScrapKaleido", component: ScrapKaleido, frames: 240 },
  { id: "MirrorFlip", component: MirrorFlip, frames: 270 },
  { id: "FoldedBand", component: FoldedBand, frames: 300 },
  { id: "SpringStack", component: SpringStack, frames: 270 },
  { id: "OddReflection", component: OddReflection, frames: 270 },
  { id: "ShrinkTrail", component: ShrinkTrail, frames: 240 },
  { id: "CornerFlip", component: CornerFlip, frames: 270 },
  { id: "LiftedGround", component: LiftedGround, frames: 270 },
  { id: "HalfPair", component: HalfPair, frames: 240 },
];
