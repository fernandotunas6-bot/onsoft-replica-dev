import { useEffect, useState } from "react";
import { useAuthMotionActive } from "./use-auth-motion-active";

const slides = [
  {
    eyebrow: "Sistema Integrado de Gestão",
    title: "A instituição em pleno controlo operacional.",
    text: "Secretaria académica, estudantes, turmas, contabilidade, propinas e relatórios integrados com segurança e rapidez.",
  },
  {
    eyebrow: "Aulas presenciais e à distância",
    title: "A sala de aula ligada a cada aluno.",
    text: "Aulas em directo, presenças, sumários e materiais partilhados com os estudantes onde quer que estejam.",
  },
  {
    eyebrow: "Tesouraria e propinas",
    title: "Cobranças claras, recibos imediatos.",
    text: "Facturas, pagamentos, caixa e extractos acompanhados em tempo real, com relatórios prontos a imprimir.",
  },
  {
    eyebrow: "Pautas e avaliações",
    title: "Notas oficiais sem erros de cálculo.",
    text: "Mini-pautas, pautas finais e boletins gerados automaticamente segundo as regras em vigor.",
  },
];

/** Textos do painel de entrada que deslizam suavemente para a esquerda. */
export function AuthHeroSlides() {
  const [index, setIndex] = useState(0);
  const active = useAuthMotionActive();
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setIndex((i) => (i + 1) % slides.length), 6000);
    return () => window.clearInterval(id);
  }, [active]);

  return (
    <div className="relative max-w-xl">
      <div className="grid items-end overflow-hidden py-2">
        {slides.map((s, i) => {
          // O que sai desvanece em 300 ms e só depois entra o seguinte: com os dois a 700 ms
          // ao mesmo tempo, os títulos ficavam sobrepostos e ilegíveis (análise 23, P3-7).
          const offset =
            i === index
              ? "translate-x-0 opacity-100 duration-700 delay-300"
              : i === (index - 1 + slides.length) % slides.length
                ? "-translate-x-10 opacity-0 duration-300"
                : "translate-x-10 opacity-0 duration-300";
          return (
            <div
              key={s.title}
              aria-hidden={i !== index}
              className={`col-start-1 row-start-1 transition-all ease-out ${offset}`}
            >
              <p className="text-xs font-medium opacity-80">{s.eyebrow}</p>
              {/* h2: o título da página é o do formulário (AuthGate); aqui havia quatro h1. */}
              <h2 className="mt-4 font-display text-[clamp(28px,3vw,44px)] font-semibold leading-[1.12] tracking-tight">
                {s.title}
              </h2>
              <p className="mt-5 max-w-lg text-sm leading-relaxed opacity-85">{s.text}</p>
            </div>
          );
        })}
      </div>
      {/* 24×24 px de área clicável (WCAG 2.5.8) em px: a raiz reduzida faz h-6 dar 16,5 px. */}
      <div className="mt-4 flex">
        {slides.map((s, i) => (
          <button
            key={s.title}
            type="button"
            aria-label={`Mostrar: ${s.eyebrow}`}
            aria-pressed={i === index}
            onClick={() => setIndex(i)}
            className="flex h-[24px] min-w-[24px] items-center justify-center"
          >
            <span
              className={`block h-1.5 rounded-full bg-primary-foreground transition-all duration-500 ${i === index ? "w-6 opacity-90" : "w-1.5 opacity-40"}`}
            />
          </button>
        ))}
      </div>
    </div>
  );
}
