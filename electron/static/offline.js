// Volta ao portal quando a rede regressa (ou quando a pessoa carrega em «Tentar de novo»).
(() => {
  const portal = new URLSearchParams(location.search).get("portal") || "https://portal-siga.com/";
  let target = "https://portal-siga.com/";
  try {
    const url = new URL(portal);
    if (url.protocol === "https:" || url.hostname === "localhost" || url.hostname === "127.0.0.1") {
      target = url.href;
    }
  } catch {
    // Endereço inválido: fica o oficial.
  }
  const link = document.getElementById("tentar");
  const estado = document.getElementById("estado");
  link.setAttribute("href", target);
  const tentar = () => {
    estado.textContent = "A ligar ao SIGA…";
    location.href = target;
  };
  window.addEventListener("online", tentar);
  if (navigator.onLine === false) estado.textContent = "Este computador está sem rede.";
  else estado.textContent = "O SIGA não respondeu. Vamos tentar de novo dentro de 30 s.";
  setInterval(() => {
    if (navigator.onLine !== false) tentar();
  }, 30_000);
})();
