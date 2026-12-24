import type { Box } from '../../plane/src/api'

const placed = ({ x, y, width, height }: Box, by: number, unit: string): string =>
  `left: ${x * by}${unit}; top: ${y * by}${unit}; width: ${width * by}${unit}; height: ${height * by}${unit}`
export const boxStyle = (box: Box): string => placed(box, 1, 'px')
export const partStyle = (part: Box): string => placed(part, 100, '%')
