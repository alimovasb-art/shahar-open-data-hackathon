"use client";

// If something on the page breaks, the person gets a way back instead of a blank screen.
import { useEffect } from "react";

const TEXT = {
  ru: { title: "Что-то пошло не так", body: "Страница споткнулась. Данные на месте: перезагрузите вид, и карта откроется снова.", retry: "Открыть снова", home: "На главную" },
  uz: { title: "Nimadir noto‘g‘ri ketdi", body: "Sahifa to‘xtab qoldi. Ma’lumotlar joyida: ko‘rinishni qayta yuklang, xarita yana ochiladi.", retry: "Qayta ochish", home: "Bosh sahifa" },
  en: { title: "Something went wrong", body: "The page stumbled. The data is fine: reload the view and the map opens again.", retry: "Open again", home: "Home" },
};

export default function ErrorView({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  const saved = typeof window !== "undefined" ? localStorage.getItem("sp-lang") : null;
  const t = TEXT[saved === "uz" || saved === "en" ? saved : "ru"];
  return (
    <main className="crash" role="alert">
      <h1>{t.title}</h1>
      <p>{t.body}</p>
      <div className="crash-btns">
        <button className="btn btn-primary" onClick={() => reset()}>{t.retry}</button>
        <button className="btn btn-ghost" onClick={() => { location.hash = ""; location.reload(); }}>{t.home}</button>
      </div>
    </main>
  );
}
