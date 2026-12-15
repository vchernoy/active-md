export type Geometry = {
  readonly script: string;
  readonly parts: readonly { name: string; color: string }[];
};

type Field = readonly [name: string, min: number, max: number];
type Template = {
  readonly label: string;
  readonly fields: readonly Field[];
  build(values: readonly number[]): Geometry | undefined;
};

// Scripts and part names come from the host. A document can choose a template and
// supply bounded numbers through Calc.
export const scultaModels = new Map<string, Template>([
  ['mounting-plate', {
    label: 'Mounting plate',
    fields: [['length', 40, 160], ['width', 24, 100], ['thickness', 2, 20], ['holeDiameter', 4, 16], ['holeOffset', 2, 80]],
    build(values) {
      const [length, width, thickness, diameter, offset] = values as readonly [number, number, number, number, number];
      if (offset <= diameter / 2 || offset + diameter / 2 >= length / 2) return;
      return {
        script: `plate = box(${length}, ${width}, ${thickness}) | cut(cyl(${diameter / 2}, ${thickness * 2}), at=[(-${offset},0,0),(${offset},0,0)])`,
        parts: [{ name: 'plate', color: '#327899' }],
      };
    },
  }],
  ['battery-enclosure', {
    label: 'Battery enclosure',
    fields: [['caseLength', 50, 100], ['caseWidth', 26, 55], ['wall', 2, 6], ['batteryLength', 38, 76], ['batteryWidth', 18, 42], ['lift', 0, 27]],
    build(values) {
      const [length, width, wall, batteryLength, batteryWidth, lift] = values as readonly [number, number, number, number, number, number];
      const fits = batteryLength <= length - wall * 2 && batteryWidth <= width - wall * 2;
      const batteryZ = fits ? wall + lift : Math.max(18, wall + lift);
      return {
        script: [
          `shell = box(${length}, ${width}, 16, z0=0) | cut(box(${length - 2 * wall}, ${width - 2 * wall}, 18, z0=${wall}))`,
          `battery = box(${batteryLength}, ${batteryWidth}, 9, z0=${batteryZ})`,
        ].join('\n'),
        parts: [{ name: 'shell', color: '#326b98' }, { name: 'battery', color: fits ? '#35916b' : '#ca673e' }],
      };
    },
  }],
  ['cable-spool', {
    label: 'Cable spool',
    fields: [['rim', 60, 120], ['core', 24, 50], ['bed', 24, 60], ['woundRadius', 12, 60], ['woundWidth', 0, 60]],
    build(values) {
      const [rim, core, bed, woundRadius, woundWidth] = values as readonly [number, number, number, number, number];
      if (woundRadius < core / 2 || woundRadius > rim / 2 || woundWidth > bed) return;
      const side = bed / 2 + 2;
      const script = [
        `drum = cyl(${core / 2}, ${bed}, segs=48)`,
        `top = cyl(${rim / 2}, 4, segs=48) | move(0,0,${side})`,
        `bottom = cyl(${rim / 2}, 4, segs=48) | move(0,0,-${side})`,
      ];
      const parts = ['drum', 'top', 'bottom'].map(name => ({ name, color: '#326b98' }));
      if (woundRadius > core / 2 && woundWidth > 0) {
        script.push(`cable = cyl(${woundRadius}, ${woundWidth}, segs=48) | cut(cyl(${core / 2}, ${woundWidth + 2}, segs=48))`);
        parts.push({ name: 'cable', color: '#d88c34' });
      }
      return { script: script.join('\n'), parts };
    },
  }],
]);
