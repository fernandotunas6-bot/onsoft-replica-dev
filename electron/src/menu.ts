import { Menu, app, shell, type MenuItemConstructorOptions } from "electron";
import { OFFICIAL_PORTAL_URL } from "./config";

/**
 * macOS: sem os menus Editar e Janela, Cmd+C/V/X/Z/A e Cmd+W/M não funcionam.
 * Windows e Linux: sem barra de menus; copiar/colar são do próprio Chromium e o
 * portal trata F5, Ctrl+P, Alt+←/→ e o zoom (com confirmação antes de recarregar).
 */
export function installMenu() {
  if (process.platform !== "darwin") {
    Menu.setApplicationMenu(null);
    return;
  }
  const template: MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [
        { role: "about", label: `Sobre o ${app.name}` },
        { type: "separator" },
        { role: "hide", label: `Ocultar ${app.name}` },
        { role: "hideOthers", label: "Ocultar outros" },
        { role: "unhide", label: "Mostrar tudo" },
        { type: "separator" },
        { role: "quit", label: `Sair do ${app.name}` },
      ],
    },
    {
      label: "Editar",
      submenu: [
        { role: "undo", label: "Desfazer" },
        { role: "redo", label: "Refazer" },
        { type: "separator" },
        { role: "cut", label: "Cortar" },
        { role: "copy", label: "Copiar" },
        { role: "paste", label: "Colar" },
        { role: "pasteAndMatchStyle", label: "Colar com o mesmo estilo" },
        { role: "delete", label: "Apagar" },
        { role: "selectAll", label: "Seleccionar tudo" },
      ],
    },
    {
      label: "Janela",
      role: "window",
      submenu: [
        { role: "minimize", label: "Minimizar" },
        { role: "zoom", label: "Ajustar" },
        { role: "close", label: "Fechar" },
        { type: "separator" },
        { role: "front", label: "Trazer tudo para a frente" },
      ],
    },
    {
      label: "Ajuda",
      role: "help",
      submenu: [
        {
          label: "Abrir o SIGA no navegador",
          click: () => void shell.openExternal(OFFICIAL_PORTAL_URL),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
