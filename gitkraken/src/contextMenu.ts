import { Menu } from "@tauri-apps/api/menu";

export type MenuItem =
  | { text: string; action: () => void; enabled?: boolean; checked?: boolean }
  | { text: string; items: MenuItem[] }
  | { item: "Separator" };

export async function showMenu(items: MenuItem[]) {
  const menu = await Menu.new({ items });
  await menu.popup();
}
