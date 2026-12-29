import { PARTY_ROOM_WORLD, type FurnitureProp, type WorldDefinition } from '@shared/index.ts';

export class World {
  public readonly definition: WorldDefinition;
  public readonly sortedFurniture: readonly FurnitureProp[];

  constructor(definition: WorldDefinition = PARTY_ROOM_WORLD) {
    this.definition = definition;
    this.sortedFurniture = [...definition.furniture].sort((a, b) => a.sortY - b.sortY);
  }

  get width(): number {
    return this.definition.width;
  }

  get height(): number {
    return this.definition.height;
  }

  get tileSize(): number {
    return this.definition.tileSize;
  }
}
