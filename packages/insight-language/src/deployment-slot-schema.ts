import type { AttributeDefinition } from "./contracts.js";
import { TYPE_CAPABILITIES } from "./semantic-capabilities.js";
import { TypeSystem } from "./type-system.js";

/**
 * Deployment types own slot contracts. Environment types remain a legacy
 * source so existing 3.2 projects continue to link while they migrate.
 */
export function deploymentSlotSchemaTypes(typeSystem: TypeSystem): readonly string[] {
  return unique([
    ...typeSystem.typesWithCapability(TYPE_CAPABILITIES.deployment),
    ...typeSystem.typesWithCapability(TYPE_CAPABILITIES.environment),
  ]);
}

export function deploymentSlotAttributes(typeSystem: TypeSystem): readonly AttributeDefinition[] {
  return deploymentSlotSchemaTypes(typeSystem)
    .flatMap((type) => [...typeSystem.attributes(type).values()]);
}

export function deploymentSlotAttributeTypes(
  typeSystem: TypeSystem,
  attributeName: string,
): readonly string[] {
  return unique(deploymentSlotSchemaTypes(typeSystem).flatMap((type) => {
    const attribute = typeSystem.attribute(type, attributeName);
    const valueType = attribute === undefined ? undefined : attributeValueType(attribute);
    return valueType === undefined ? [] : [valueType];
  }));
}

export function attributeValueType(
  attribute: Pick<AttributeDefinition, "type" | "list" | "listElementType">,
): string | undefined {
  return attribute.list === true ? attribute.listElementType ?? attribute.type : attribute.type;
}

function unique<T>(items: readonly T[]): T[] {
  return [...new Set(items)];
}
