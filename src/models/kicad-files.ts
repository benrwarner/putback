/** Chip package models in KiCad's 3D library, by folder. Every name was checked against the KiCad mirror on GitHub (test/fixtures/kicad-verified.txt). */
const SIZED: Record<string, string> = {
  Package_SO: `
    HSOP-8-1EP_3.9x4.9mm_P1.27mm_EP2.41x3.1mm HTSSOP-20-1EP_4.4x6.5mm_P0.65mm_EP3.4x6.5mm HTSSOP-28-1EP_4.4x9.7mm_P0.65mm_EP3.4x9.5mm
    HTSSOP-32-1EP_6.1x11mm_P0.65mm_EP5.2x11mm HTSSOP-56-1EP_6.1x14mm_P0.5mm_EP3.61x6.35mm MSOP-10_3x3mm_P0.5mm MSOP-12_3x4mm_P0.65mm MSOP-16_3x4mm_P0.5mm
    MSOP-8_3x3mm_P0.65mm QSOP-16_3.9x4.9mm_P0.635mm QSOP-20_3.9x8.7mm_P0.635mm QSOP-24_3.9x8.7mm_P0.635mm SO-20_12.8x7.5mm_P1.27mm SO-4_4.4x2.3mm_P1.27mm
    SO-4_4.4x3.6mm_P2.54mm SO-4_4.4x4.3mm_P2.54mm SO-4_7.6x3.6mm_P2.54mm SO-5_4.4x3.6mm_P1.27mm SO-6_4.4x3.6mm_P1.27mm SO-8_5.3x6.2mm_P1.27mm SOIC-14W_7.5x9.0mm_P1.27mm
    SOIC-14_3.9x8.7mm_P1.27mm SOIC-16W_5.3x10.2mm_P1.27mm SOIC-16W_7.5x10.3mm_P1.27mm SOIC-16W_7.5x12.8mm_P1.27mm SOIC-16_3.9x9.9mm_P1.27mm SOIC-18W_7.5x11.6mm_P1.27mm
    SOIC-20W_7.5x12.8mm_P1.27mm SOIC-24W_7.5x15.4mm_P1.27mm SOIC-28W_7.5x17.9mm_P1.27mm SOIC-28W_7.5x18.7mm_P1.27mm SOIC-8_3.9x4.9mm_P1.27mm SOIC-8_5.275x5.275mm_P1.27mm
    SOP-16_4.4x10.4mm_P1.27mm SOP-16_7.5x10.4mm_P1.27mm SOP-18_7.0x12.5mm_P1.27mm SOP-4_3.8x4.1mm_P2.54mm SOP-4_4.4x2.6mm_P1.27mm SSOP-10_3.9x4.9mm_P1.00mm
    SSOP-14_5.3x6.2mm_P0.65mm SSOP-16_3.9x4.9mm_P0.635mm SSOP-16_4.4x5.2mm_P0.65mm SSOP-16_5.3x6.2mm_P0.65mm SSOP-18_4.4x6.5mm_P0.65mm SSOP-20_3.9x8.7mm_P0.635mm
    SSOP-20_4.4x6.5mm_P0.65mm SSOP-20_5.3x7.2mm_P0.65mm SSOP-24_3.9x8.7mm_P0.635mm SSOP-24_5.3x8.2mm_P0.65mm SSOP-28_3.9x9.9mm_P0.635mm SSOP-28_5.3x10.2mm_P0.65mm
    SSOP-32_11.305x20.495mm_P1.27mm SSOP-44_5.3x12.8mm_P0.5mm SSOP-48_7.5x15.9mm_P0.635mm SSOP-56_7.5x18.5mm_P0.635mm SSOP-8_2.95x2.8mm_P0.65mm SSOP-8_3.9x5.05mm_P1.27mm
    SSOP-8_5.25x5.24mm_P1.27mm TSSOP-10_3x3mm_P0.5mm TSSOP-14_4.4x5mm_P0.65mm TSSOP-16_4.4x5mm_P0.65mm TSSOP-20_4.4x5mm_P0.5mm TSSOP-20_4.4x6.5mm_P0.65mm
    TSSOP-24_4.4x5mm_P0.4mm TSSOP-24_4.4x6.5mm_P0.5mm TSSOP-24_4.4x7.8mm_P0.65mm TSSOP-24_6.1x7.8mm_P0.65mm TSSOP-28_4.4x7.8mm_P0.5mm TSSOP-28_4.4x9.7mm_P0.65mm
    TSSOP-28_6.1x7.8mm_P0.5mm TSSOP-28_6.1x9.7mm_P0.65mm TSSOP-28_8x9.7mm_P0.65mm TSSOP-30_4.4x7.8mm_P0.5mm TSSOP-30_6.1x9.7mm_P0.65mm TSSOP-32_4.4x6.5mm_P0.4mm
    TSSOP-32_6.1x11mm_P0.65mm TSSOP-32_8x11mm_P0.65mm TSSOP-36_4.4x7.8mm_P0.4mm TSSOP-36_4.4x9.7mm_P0.5mm TSSOP-36_6.1x12.5mm_P0.65mm TSSOP-36_6.1x7.8mm_P0.4mm
    TSSOP-36_6.1x9.7mm_P0.5mm TSSOP-36_8x12.5mm_P0.65mm TSSOP-36_8x9.7mm_P0.5mm TSSOP-38_4.4x9.7mm_P0.5mm TSSOP-38_6.1x12.5mm_P0.65mm TSSOP-40_6.1x11mm_P0.5mm
    TSSOP-40_6.1x14mm_P0.65mm TSSOP-40_8x11mm_P0.5mm TSSOP-40_8x14mm_P0.65mm TSSOP-44_4.4x11.2mm_P0.5mm TSSOP-44_4.4x11mm_P0.5mm TSSOP-44_6.1x11mm_P0.5mm
    TSSOP-48_4.4x9.7mm_P0.4mm TSSOP-48_6.1x12.5mm_P0.5mm TSSOP-48_6.1x9.7mm_P0.4mm TSSOP-48_8x12.5mm_P0.5mm TSSOP-48_8x9.7mm_P0.4mm TSSOP-50_4.4x12.5mm_P0.5mm
    TSSOP-52_6.1x11mm_P0.4mm TSSOP-52_8x11mm_P0.4mm TSSOP-56_6.1x12.5mm_P0.4mm TSSOP-56_6.1x14mm_P0.5mm TSSOP-56_8x12.5mm_P0.4mm TSSOP-56_8x14mm_P0.5mm
    TSSOP-60_8x12.5mm_P0.4mm TSSOP-64_6.1x14mm_P0.4mm TSSOP-64_6.1x17mm_P0.5mm TSSOP-64_8x14mm_P0.4mm TSSOP-68_8x14mm_P0.4mm TSSOP-80_6.1x17mm_P0.4mm
    TSSOP-8_3x3mm_P0.65mm TSSOP-8_4.4x3mm_P0.65mm VSSOP-10_3x3mm_P0.5mm VSSOP-8_2.3x2mm_P0.5mm VSSOP-8_2.4x2.1mm_P0.5mm VSSOP-8_3.0x3.0mm_P0.65mm
  `,
  Package_QFP: `
    LQFP-100_14x14mm_P0.5mm LQFP-128_14x14mm_P0.4mm LQFP-128_14x20mm_P0.5mm LQFP-144_20x20mm_P0.5mm LQFP-160_24x24mm_P0.5mm LQFP-176_20x20mm_P0.4mm
    LQFP-176_24x24mm_P0.5mm LQFP-208_28x28mm_P0.5mm LQFP-216_24x24mm_P0.4mm LQFP-32_5x5mm_P0.5mm LQFP-32_7x7mm_P0.8mm LQFP-36_7x7mm_P0.65mm LQFP-44_10x10mm_P0.8mm
    LQFP-48_7x7mm_P0.5mm LQFP-52_10x10mm_P0.65mm LQFP-52_14x14mm_P1mm LQFP-64_10x10mm_P0.5mm LQFP-64_14x14mm_P0.8mm LQFP-64_7x7mm_P0.4mm LQFP-80_10x10mm_P0.4mm
    LQFP-80_12x12mm_P0.5mm LQFP-80_14x14mm_P0.65mm PQFP-100_14x20mm_P0.65mm PQFP-112_20x20mm_P0.65mm PQFP-132_24x24mm_P0.635mm PQFP-144_28x28mm_P0.65mm
    PQFP-160_28x28mm_P0.65mm PQFP-208_28x28mm_P0.5mm PQFP-240_32.1x32.1mm_P0.5mm PQFP-256_28x28mm_P0.4mm PQFP-44_10x10mm_P0.8mm PQFP-80_14x20mm_P0.8mm
    TQFP-100_12x12mm_P0.4mm TQFP-100_14x14mm_P0.5mm TQFP-120_14x14mm_P0.4mm TQFP-128_14x14mm_P0.4mm TQFP-144_16x16mm_P0.4mm TQFP-144_20x20mm_P0.5mm
    TQFP-176_24x24mm_P0.5mm TQFP-32_7x7mm_P0.8mm TQFP-44_10x10mm_P0.8mm TQFP-48_7x7mm_P0.5mm TQFP-64_10x10mm_P0.5mm TQFP-64_14x14mm_P0.8mm TQFP-64_7x7mm_P0.4mm
    TQFP-80_12x12mm_P0.5mm TQFP-80_14x14mm_P0.65mm
  `,
  Package_DFN_QFN: `
    DFN-10-1EP_2x3mm_P0.5mm_EP0.64x2.4mm DFN-10-1EP_3x3mm_P0.5mm_EP1.75x2.7mm DFN-10-1EP_4x4mm_P0.65mm_EP2.65x3.05mm DFN-10_2x2mm_P0.4mm
    DFN-12-1EP_2x3mm_P0.45mm_EP0.64x2.4mm DFN-12-1EP_3x3mm_P0.45mm_EP1.66x2.38mm DFN-12-1EP_3x3mm_P0.5mm_EP2.05x2.86mm DFN-12-1EP_3x4mm_P0.5mm_EP1.7x3.3mm
    DFN-12-1EP_4x4mm_P0.5mm_EP2.66x3.38mm DFN-12-1EP_4x4mm_P0.65mm_EP2.64x3.54mm DFN-14-1EP_3x3mm_P0.4mm_EP1.78x2.35mm DFN-14-1EP_3x4.5mm_P0.65mm
    DFN-14-1EP_3x4mm_P0.5mm_EP1.7x3.3mm DFN-14-1EP_4x4mm_P0.5mm_EP2.86x3.6mm DFN-16-1EP_3x4mm_P0.45mm_EP1.7x3.3mm DFN-16-1EP_3x5mm_P0.5mm_EP1.66x4.4mm
    DFN-16-1EP_4x5mm_P0.5mm_EP2.44x4.34mm DFN-16-1EP_5x5mm_P0.5mm_EP3.46x4mm DFN-18-1EP_3x5mm_P0.5mm_EP1.66x4.4mm DFN-18-1EP_4x5mm_P0.5mm_EP2.44x4.34mm
    DFN-20-1EP_5x6mm_P0.5mm_EP3.24x4.24mm DFN-22-1EP_5x6mm_P0.5mm_EP3.14x4.3mm DFN-24-1EP_4x7mm_P0.5mm_EP2.64x6.44mm DFN-32-1EP_4x7mm_P0.4mm_EP2.64x6.44mm
    DFN-44-1EP_5x8.9mm_P0.4mm_EP3.7x8.4mm DFN-6-1EP_1.2x1.2mm_P0.4mm_EP0.3x0.94mm DFN-6-1EP_2x1.8mm_P0.5mm_EP1.2x1.6mm DFN-6-1EP_2x2mm_P0.5mm_EP0.61x1.42mm
    DFN-6-1EP_2x2mm_P0.65mm_EP1x1.6mm DFN-6-1EP_3x3mm_P0.95mm_EP1.7x2.6mm DFN-6-1EP_3x3mm_P1mm_EP1.5x2.4mm DFN-6_1.3x1.2mm_P0.4mm DFN-8-1EP_2x2mm_P0.45mm_EP0.64x1.38mm
    DFN-8_2x2mm_P0.5mm DFN-8-1EP_2x3mm_P0.5mm_EP0.61x2.2mm DFN-8-1EP_3x2mm_P0.45mm_EP1.66x1.36mm DFN-8-1EP_3x2mm_P0.5mm_EP1.3x1.5mm DFN-8-1EP_3x3mm_P0.5mm_EP1.66x2.38mm
    DFN-8-1EP_3x3mm_P0.65mm_EP1.55x2.4mm DFN-8-1EP_4x4mm_P0.8mm_EP2.5x3.6mm DFN-8-1EP_6x5mm_P1.27mm_EP2x2mm QFN-12-1EP_3x3mm_P0.5mm_EP1.65x1.65mm
    QFN-16-1EP_3x3mm_P0.5mm_EP1.8x1.8mm QFN-16-1EP_4x4mm_P0.65mm_EP2.1x2.1mm QFN-16-1EP_5x5mm_P0.8mm_EP2.7x2.7mm QFN-20-1EP_3x3mm_P0.45mm_EP1.6x1.6mm
    QFN-20-1EP_3x4mm_P0.5mm_EP1.65x2.65mm QFN-20-1EP_4x4mm_P0.5mm QFN-20-1EP_4x5mm_P0.5mm_EP2.65x3.65mm QFN-20-1EP_5x5mm_P0.65mm_EP3.35x3.35mm QFN-24_3x3mm_P0.4mm
    QFN-24-1EP_3x4mm_P0.4mm_EP1.65x2.65mm QFN-24_4x4mm_P0.5mm QFN-24-1EP_4x5mm_P0.5mm_EP2.65x3.65mm QFN-24-1EP_5x5mm_P0.65mm_EP3.2x3.2mm
    QFN-28-1EP_3x6mm_P0.5mm_EP1.7x4.75mm QFN-28-1EP_4x4mm_P0.45mm_EP2.4x2.4mm QFN-28-1EP_4x4mm_P0.4mm_EP2.4x2.4mm QFN-28-1EP_4x5mm_P0.5mm_EP2.65x3.25mm
    QFN-28-1EP_5x5mm_P0.5mm_EP3.35x3.35mm QFN-28-1EP_5x6mm_P0.5mm_EP3.65x4.65mm QFN-28-1EP_6x6mm_P0.65mm_EP4.8x4.8mm QFN-28_4x4mm_P0.5mm
    QFN-32-1EP_4x4mm_P0.4mm_EP2.9x2.9mm QFN-32-1EP_5x5mm_P0.5mm_EP3.1x3.1mm QFN-32-1EP_7x7mm_P0.65mm_EP4.7x4.7mm QFN-36-1EP_5x6mm_P0.5mm_EP3.6x4.1mm
    QFN-36-1EP_6x6mm_P0.5mm_EP3.7x3.7mm QFN-38-1EP_4x6mm_P0.4mm_EP2.65x4.65mm QFN-38-1EP_5x7mm_P0.5mm_EP3.15x5.15mm QFN-40-1EP_5x5mm_P0.4mm_EP3.6x3.6mm
    QFN-40-1EP_6x6mm_P0.5mm QFN-42-1EP_5x6mm_P0.4mm_EP3.7x4.7mm QFN-44-1EP_7x7mm_P0.5mm_EP5.2x5.2mm QFN-44-1EP_8x8mm_P0.65mm_EP6.6x6.6mm
    QFN-44-1EP_9x9mm_P0.65mm_EP7.5x7.5mm QFN-48-1EP_5x5mm_P0.35mm_EP3.7x3.7mm QFN-48-1EP_6x6mm_P0.4mm_EP4.3x4.3mm QFN-48-1EP_7x7mm_P0.5mm_EP5.3x5.3mm
    QFN-52-1EP_7x8mm_P0.5mm_EP5.41x6.45mm QFN-56-1EP_7x7mm_P0.4mm_EP5.6x5.6mm QFN-56-1EP_8x8mm_P0.5mm_EP4.5x5.2mm QFN-64-1EP_8x8mm_P0.4mm_EP6.5x6.5mm
    QFN-64-1EP_9x9mm_P0.5mm_EP6x6mm QFN-68-1EP_8x8mm_P0.4mm_EP5.2x5.2mm QFN-76-1EP_9x9mm_P0.4mm_EP3.8x3.8mm TDFN-12_2x3mm_P0.5mm TDFN-6-1EP_2.5x2.5mm_P0.65mm_EP1.3x2mm
    TDFN-8-1EP_3x2mm_P0.5mm_EP1.80x1.65mm TQFN-16-1EP_3x3mm_P0.5mm_EP1.6x1.6mm TQFN-20-1EP_5x5mm_P0.65mm_EP3.1x3.1mm UDFN-10_1.35x2.6mm_P0.5mm UQFN-10_1.3x1.8mm_P0.4mm
    UQFN-10_1.4x1.8mm_P0.4mm UQFN-10_1.6x2.1mm_P0.5mm UQFN-16-1EP_3x3mm_P0.5mm_EP1.75x1.75mm UQFN-16-1EP_4x4mm_P0.65mm_EP2.7x2.7mm UQFN-20-1EP_3x3mm_P0.4mm_EP1.85x1.85mm
    UQFN-20-1EP_4x4mm_P0.5mm_EP2.8x2.8mm UQFN-28-1EP_4x4mm_P0.4mm_EP2.35x2.35mm UQFN-40-1EP_5x5mm_P0.4mm_EP3.8x3.8mm UQFN-48-1EP_6x6mm_P0.4mm_EP4.45x4.45mm
    VQFN-20-1EP_3x3mm_P0.45mm_EP1.55x1.55mm VQFN-24-1EP_4x4mm_P0.5mm_EP2.45x2.45mm VQFN-28-1EP_4x5mm_P0.5mm_EP2.55x3.55mm WDFN-12-1EP_3x3mm_P0.45mm_EP1.7x2.5mm
    WDFN-8-1EP_3x2mm_P0.5mm_EP1.3x1.4mm WDFN-8-1EP_4x3mm_P0.65mm_EP2.4x1.8mm WDFN-8_2x2mm_P0.5mm WQFN-14-1EP_2.5x2.5mm_P0.5mm_EP1.45x1.45mm
    WQFN-16-1EP_3x3mm_P0.5mm_EP1.6x1.6mm WQFN-16-1EP_4x4mm_P0.65mm_EP2.1x2.1mm WQFN-20-1EP_2.5x4.5mm_P0.5mm_EP1x2.9mm WQFN-24-1EP_4x4mm_P0.5mm_EP2.7x2.7mm
    WQFN-32-1EP_5x5mm_P0.5mm_EP3.1x3.1mm
  `,
  Package_SON: `
    USON-10_2.5x1.0mm_P0.5mm USON-20_2x4mm_P0.4mm VSON-10-1EP_3x3mm_P0.5mm_EP1.2x2mm WSON-14-1EP_4.0x4.0mm_P0.5mm_EP2.6x2.6mm WSON-6-1EP_2x2mm_P0.65mm_EP1x1.6mm
    WSON-6_1.5x1.5mm_P0.5mm WSON-8-1EP_2x2mm_P0.5mm_EP0.9x1.6mm WSON-8-1EP_3x3mm_P0.5mm_EP1.6x2.0mm WSON-8_4x4mm_P0.8mm
  `,
};

export interface SizedFile { path: string; family: string; pins: number; size: [number, number]; pitch: number }
export const SIZED_FILES: SizedFile[] = Object.entries(SIZED).flatMap(([dir, names]) => names.trim().split(/\s+/).map((name) => {
  const m = /^([A-Z]+)-(\d+)W?(?:-1EP)?_([\d.]+)x([\d.]+)mm_P([\d.]+)mm/.exec(name)!;
  return { path: `${dir}.3dshapes/${name}`, family: m[1]!, pins: Number(m[2]), size: [Number(m[3]), Number(m[4])].sort((a, b) => a - b) as [number, number], pitch: Number(m[5]) };
}));
