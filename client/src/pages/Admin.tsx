import { Link } from "wouter";
import { ArrowLeft, ArrowRight, BadgeCheck, Check, Clock3, MapPin, X } from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { DemoNote, Footer, Header } from "@/components/Site";
import { formatDate, useDemo } from "@/lib/demoStore";
import { trpc } from "@/lib/trpc";

export default function AdminPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const { data: localData, setData } = useDemo();
  const pendingQuery = trpc.admin.pendingSalons.useQuery(undefined, { enabled: isAdmin, retry: false });
  const isServerMode = Boolean(pendingQuery.data);
  const decideMutation = trpc.admin.decideSalon.useMutation({ onSuccess: () => pendingQuery.refetch() });
  const pending = pendingQuery.data ?? localData.salons.filter(s => s.status === "pending").map(s => ({ id: s.id, dbId: Number(s.id.replace(/\D/g, "")) || 0, name: s.name, code: s.code, city: s.city, address: s.address, phone: s.phone, submittedAt: s.submittedAt, status: s.status }));
  const decide = (id: string, dbId: number, status: "approved" | "rejected") => {
    if (isServerMode) decideMutation.mutate({ id: dbId, status });
    else setData(prev => ({ ...prev, salons: prev.salons.map(s => s.id === id ? { ...s, status } : s) }));
  };
  return <div className="page-frame"><Header/><main className="admin-page"><div className="admin-topline"><Link href="/" className="back-link"><ArrowLeft size={15}/> Accueil</Link><span className="admin-mode">CONSOLE PLATEFORME · {isServerMode ? "SERVEUR" : "DÉMO"}</span></div><section className="admin-heading"><span className="eyebrow">Espace administrateur</span><h1>Les nouveaux salons<br/><em>attendent votre regard.</em></h1><p>Vérifiez les demandes d’inscription avant de publier les salons.</p></section><div className="admin-stats"><div><span>À examiner</span><b>{pending.length.toString().padStart(2,"0")}</b><Clock3 size={18}/></div><div><span>Salons validés</span><b>{localData.salons.filter(s=>s.status === "approved").length.toString().padStart(2,"0")}</b><BadgeCheck size={18}/></div><div><span>Décisions cette semaine</span><b>{localData.salons.filter(s=>s.status !== "pending").length.toString().padStart(2,"0")}</b><Check size={18}/></div></div><div className="admin-list-heading"><h2>Demandes d’inscription</h2><span>{pending.length} en attente</span></div>{pending.length ? <div className="application-list">{pending.map(salon=><article className="application-card" key={salon.id}><div className="application-date">{formatDate(salon.submittedAt)}<span>Nouvelle demande</span></div><div className="application-info"><span className="application-monogram">{salon.name.slice(0,1)}</span><div><h3>{salon.name}</h3><p><MapPin size={14}/>{salon.address} · {salon.city}</p><small>{salon.phone}</small></div></div><div className="application-code"><span>CODE ATTRIBUÉ</span><b>{salon.code}</b></div><div className="application-actions"><button className="approve-btn" onClick={()=>decide(salon.id, salon.dbId, "approved")}><Check size={15}/> Valider</button><button className="reject-btn" onClick={()=>decide(salon.id, salon.dbId, "rejected")}><X size={15}/> Refuser</button></div></article>)}</div> : <div className="admin-empty"><span><BadgeCheck size={24}/></span><h3>Tout est à jour.</h3><p>Aucune nouvelle demande à vérifier pour le moment.</p><Link href="/inscrire" className="text-link">Ajouter une demande de démonstration <ArrowRight size={15}/></Link></div>}<div className="admin-footnote"><span>ⓘ</span><p>Les décisions serveur sont réservées aux administrateurs authentifiés et doivent être journalisées avant le pilote.</p></div>{!isServerMode && <DemoNote/>}</main><Footer/></div>;
}
