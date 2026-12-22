export type ProductId = "visage" | "fuji" | "sectra";

export interface ProductRole {
  id: string;
  label: string;
  defaultPort: number;
  /** When true, the SE sets how many of these hosts exist. */
  countable: boolean;
  defaultCount: number;
}

export interface ProductDefinition {
  id: ProductId;
  name: string;
  ready: boolean;
  summary: string;
  roles: ProductRole[];
}

export const PRODUCTS: ProductDefinition[] = [
  {
    id: "visage",
    name: "Visage",
    ready: true,
    summary: "Render servers on TCP 6100 and a backend on TCP 443.",
    roles: [
      {
        id: "render",
        label: "Render server",
        defaultPort: 6100,
        countable: true,
        defaultCount: 1,
      },
      {
        id: "backend",
        label: "Backend server",
        defaultPort: 443,
        countable: false,
        defaultCount: 1,
      },
    ],
  },
  {
    id: "fuji",
    name: "Fuji Synapse",
    ready: false,
    summary: "Parameters will be added when Fuji Synapse validation is ready.",
    roles: [],
  },
  {
    id: "sectra",
    name: "Sectra",
    ready: false,
    summary: "Parameters will be added when Sectra validation is ready.",
    roles: [],
  },
];

export interface HostField {
  key: string;
  productId: ProductId;
  roleId: string;
  label: string;
  fqdn: string;
  port: number;
}

export function hostsForProduct(
  product: ProductDefinition,
  counts: Record<string, number>,
  existing: HostField[] = [],
): HostField[] {
  const hosts: HostField[] = [];
  for (const role of product.roles) {
    const count = role.countable ? Math.max(1, counts[role.id] ?? role.defaultCount) : 1;
    for (let index = 0; index < count; index += 1) {
      const key = `${product.id}-${role.id}-${index}`;
      const prior = existing.find((host) => host.key === key);
      const label =
        role.countable && count > 1 ? `${role.label} ${index + 1}` : role.label;
      hosts.push({
        key,
        productId: product.id,
        roleId: role.id,
        label,
        fqdn: prior?.fqdn ?? "",
        port: prior?.port ?? role.defaultPort,
      });
    }
  }
  return hosts;
}
