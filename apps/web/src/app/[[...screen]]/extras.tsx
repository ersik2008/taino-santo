
"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Gift, Hourglass, ImagePlus, LockKeyhole, Plus, Snowflake, X } from "lucide-react";
import type { Direction, Group, OpenCapsule, Photo } from "@/model";
import { api, Avatar, Button, errorCode, Notice, PageHeader, Progress, Scene, TextLinks, uploadFile, useConfirmation, useLocale, useWords } from "@/components/ui";
import { dateLabel } from "@/components/words";
import { AudioDraft } from "@/components/recording";
import { SelectField } from "@/components/pickers";
import type { Mutate } from "./exchange-screen";

function media(group: string, file: string) { return "/api/media/" + group + "/" + file; }

export function CapsulePanel({ group, direction, mutate, busy, sound }: {
  group: Group; direction: Direction; mutate: Mutate; busy: boolean; sound?: () => void
}) {
  const t = useWords(), locale = useLocale();
  const [opened, setOpened] = useState<OpenCapsule | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const capsule = group[direction]?.capsule;

  if (direction === "give" && !capsule && group.phase !== "archive" && group.give?.person.available) {
    return <CapsuleDraft group={group} mutate={mutate} busy={busy} sound={sound}/>;
  }
  if (!capsule) return null;

  return <section className="stack capsule-box">
    <div className="capsule-heading"><span className="seal"><Snowflake size={24}/></span><div><h3>{t("capsule")}</h3>
      {!opened && <p className="muted">{t(direction === "give" ? "capsuleSealed" : "capsuleDate",{date:dateLabel(capsule.opensAt,locale,group.zone,true)})}</p>}
    </div></div>
    {direction === "give" && <p className="muted">{t("capsuleDate",{date:dateLabel(capsule.opensAt,locale,group.zone,true)})}</p>}
    <Notice error={error}/>
    {opened ? <div className="subcard stack appear">
      <div className="line"><Avatar person={opened.person}/><strong>{opened.person.name || t("secret")}</strong></div>
      {opened.body && <p className="preserve"><TextLinks value={opened.body}/></p>}
      {opened.file && <audio controls src={media(group.id,opened.file)} preload="none"/>}
    </div> : direction === "get" && capsule.available && <Button pending={loading} onClick={async () => {
      setLoading(true); setError("");
      if (sound) sound();
      try { setOpened(await api<OpenCapsule>("open_capsule", {group:group.id})); }
      catch (error) { setError(errorCode(error)); }
      finally { setLoading(false); }
    }}><Hourglass size={19}/>{t("openCapsule")}</Button>}
  </section>;
}

function CapsuleDraft({group, mutate, busy, sound}: {group:Group;mutate:Mutate;busy:boolean;sound?:()=>void}) {
  const t = useWords();
  const [mode,setMode] = useState<"text" | "voice">("text");
  const [body,setBody] = useState("");
  const [audio,setAudio] = useState<Blob | null>(null);
  const [pending,setPending] = useState(false);
  const [uploading,setUploading] = useState(false);
  const [error,setError] = useState("");
  const [preview,setPreview] = useState(false);
  const cached = useRef<{blob: Blob; id: string} | null>(null);
  const confirmation = useConfirmation();

  async function seal() {
    setError(""); setUploading(true);
    try {
      if (mode === "text") {
        if (await mutate("seal_capsule",{body}) && sound) sound();
      } else if (audio) {
        if (cached.current?.blob !== audio) cached.current = { blob: audio, id: await uploadFile(group.id,audio) };
        if (await mutate("seal_capsule",{file:cached.current.id}) && sound) sound();
      }
    } catch (error) { cached.current = null; setError(errorCode(error)); }
    finally { setUploading(false); }
  }

  return <><form className="stack" onSubmit={event => {
    event.preventDefault();
    confirmation.confirm({ title: t("seal"), message: t("sealConfirm"), action: () => void seal() });
  }}>
    <p className="muted">{t("capsuleHint")}</p><Notice error={error}/>
    <div className="segmented">{(["text","voice"] as const).map(kind =>
      <Button variant="quiet" key={kind} aria-pressed={kind === mode} disabled={uploading || pending} onClick={() => setMode(kind)}>{t(kind)}</Button>
    )}</div>
    {mode === "voice" ? <AudioDraft audio={audio} update={setAudio} busy={busy || uploading} onPending={setPending}/>
      : <><label>{t("capsuleText")}<textarea value={body} onChange={event => setBody(event.target.value)} rows={4} maxLength={4000} required/></label>
        {!!body.trim() && <Button variant="quiet" aria-pressed={preview} onClick={() => setPreview(!preview)}>{t("preview")}</Button>}
        {preview && !!body.trim() && <p className="subcard preserve">{body}</p>}</>}
    <Button type="submit" pending={uploading} disabled={busy || pending || !(mode === "text" ? body.trim() : audio)}><LockKeyhole size={17}/>{t("seal")}</Button>
  </form>{confirmation.dialog}</>;
}

const positions = [[44,37],[56,42],[35,49],[49,49],[61,53],[29,61],[43,59],[53,64],[69,64],[27,72],[39,72],[48,73],[60,74],[73,74],[25,81],[36,83],[47,82],[56,83],[67,82],[75,81]];

export function TreePanel({group, mutate, busy, sound}: {group:Group;mutate:Mutate;busy:boolean;sound?:()=>void}) {
  const t = useWords();
  const tasks = useRef<HTMLDivElement>(null);
  const tree = group.tree;
  if (!tree) return <TreeSetup group={group} mutate={mutate} busy={busy}/>;
  const done = tree.tasks.filter(task => task.done).length;
  return <div className="lobby-layout">
    <section className="card stack tree-card"><PageHeader title={t("tree")}/>
      <Progress value={done} total={tree.tasks.length} label={t("treeProgress",{n:done,total:tree.tasks.length})}/>
      <Scene kind="tree">{positions.slice(0,done).map(([left,top],index) =>
        <span className={"ornament ornament-" + index % 4} style={{left:left+"%",top:top+"%"}} key={index} aria-hidden="true"><Snowflake/></span>
      )}</Scene>
      {done === tree.tasks.length && !tree.opened && group.phase !== "archive"
        ? <Button disabled={busy} onClick={async () => { if (await mutate("open_surprise") && sound) sound(); }}><Gift size={22}/>{t("openSurprise")}</Button>
        : <Button variant={tree.opened ? "secondary" : "primary"} onClick={() => tasks.current?.scrollIntoView({block:"start"})}>{t("viewTasks")}</Button>}
    </section>
    <div className="stack" ref={tasks}>
      <section className="card stack"><h2>{t("tasks")}</h2>
        <ul className="tasks">{tree.tasks.map(task =>
          <li key={task.id} className="subcard"><strong>{task.title}</strong>
            {task.done ? <span className="ready-icon done" aria-label={t("taskDone")}><Check size={21}/></span>
              : group.organizer && group.phase !== "archive" && <Button variant="secondary" disabled={busy}
                onClick={async () => { if (await mutate("complete_task",{task:task.id}) && sound) sound(); }}>{t("taskDone")}</Button>}</li>
        )}</ul>
      </section>
      {tree.photos && <section className="card stack appear"><h2>{t(tree.opened ? "surprise" : "preview")}</h2>
        <Gallery photos={tree.photos} style={tree.style} src={photo => media(group.id,photo.id)}/>
      </section>}
    </div>
  </div>;
}

function Gallery({ photos, style, src }: { photos: Photo[]; style: "album" | "credits" | null; src: (photo:Photo) => string }) {
  const t = useWords();
  return <div className={"photo-gallery " + (style ?? "album")}>{photos.map(photo =>
    <figure key={photo.id}><img loading="lazy" src={src(photo)} alt={photo.caption || t("surprise")}/>{photo.caption && <figcaption>{photo.caption}</figcaption>}</figure>)}
  </div>;
}

function TreeSetup({group, mutate, busy}: {group:Group;mutate:Mutate;busy:boolean}) {
  const t = useWords();
  const [tasks,setTasks] = useState([{ id: 0, text: "" }]);
  const taskId = useRef(1);
  const [photos,setPhotos] = useState<(Photo & {file:File; preview:string})[]>([]);
  const [style,setStyle] = useState<"album" | "credits">("album");
  const [preview,setPreview] = useState(false);
  const [working,setWorking] = useState(false);
  const [error,setError] = useState("");
  const previews = useRef(new Set<string>());
  const uploaded = useRef(new Map<string,string>());
  useEffect(() => {
    const urls = previews.current;
    return () => { urls.forEach(url => URL.revokeObjectURL(url)); urls.clear(); };
  }, []);
  return <div className="lobby-layout">
    <section className="card stack tree-card tree-setup"><PageHeader title={t("tree")} description={t("treeIntro")}/><Scene kind="tree"/></section>
    <section className="card stack">
    <Notice error={error}/>
    <form className="stack" onSubmit={async event => {
      event.preventDefault(); setError(""); setWorking(true);
      try {
        const images: Photo[] = [];
        for (const photo of photos) {
          let id = uploaded.current.get(photo.id);
          if (!id) { id = await uploadFile(group.id,photo.file); uploaded.current.set(photo.id,id); }
          images.push({id,caption:photo.caption});
        }
        await mutate("launch_tree",{style,tasks:tasks.map(task => task.text),photos:images});
      } catch (error) { setError(errorCode(error)); }
      finally { setWorking(false); }
    }}>
      {tasks.map(task => <div className="field-remove" key={task.id}>
        <label>{t("task")}<input required maxLength={160} value={task.text} onChange={event => {
          const text = event.target.value; setTasks(values => values.map(item => item.id === task.id ? {...item,text} : item));
        }}/></label>
        {tasks.length > 1 && <Button className="icon" variant="quiet" aria-label={t("remove")}
          onClick={() => setTasks(values => values.filter(item => item.id !== task.id))}><X size={18}/></Button>}
      </div>)}
      {tasks.length < 20 && <Button variant="secondary" onClick={() => setTasks(values => [...values,{id:taskId.current++,text:""}])}><Plus size={18}/>{t("addTask")}</Button>}
      <SelectField label={t("surprise")} value={style} change={setStyle} options={[
        { value: "album", label: t("album") }, { value: "credits", label: t("credits") }
      ]}/>
      <p className="muted">{t("photoHint")}</p>
      {photos.map(photo => <div key={photo.id} className="draft-photo">
        <img src={photo.preview} alt="" width={52} height={52}/>
        <label>{t("photoCaption")}<input maxLength={140} value={photo.caption} onChange={event => {
          const caption = event.target.value; setPhotos(values => values.map(item => item.id === photo.id ? {...item,caption} : item));
        }}/></label>
        <Button className="icon" variant="quiet" aria-label={t("remove")} onClick={() => {
          URL.revokeObjectURL(photo.preview); previews.current.delete(photo.preview); uploaded.current.delete(photo.id);
          setPhotos(values => values.filter(item => item.id !== photo.id));
        }}><X size={18}/></Button>
      </div>)}
      {photos.length < 12 && <label className="button secondary file-label"><ImagePlus size={19}/>{t("addPhoto")}
        <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={working} onChange={event => {
          setError(""); const files = Array.from(event.target.files ?? []).slice(0,12-photos.length);
          if (files.some(file => !["image/png","image/jpeg","image/webp"].includes(file.type) || file.size > 5*1024*1024 || !file.size)) {
            setError("invalid_file"); event.target.value = ""; return;
          }
          const additions = files.map(file => {
            const preview = URL.createObjectURL(file); previews.current.add(preview);
            return {id:crypto.randomUUID(),file,caption:"",preview};
          });
          setPhotos(values => [...values,...additions]); event.target.value = "";
        }}/>
      </label>}
      {photos.length > 0 && <Button variant="quiet" aria-pressed={preview} onClick={() => setPreview(!preview)}>{t("preview")}</Button>}
      {preview && <Gallery photos={photos} style={style} src={photo => photos.find(item => item.id === photo.id)?.preview ?? ""}/>}
      <Button type="submit" pending={working} disabled={busy || !photos.length}><Gift size={19}/>{t("launchTree")}</Button>
    </form>
    </section>
  </div>;
}
