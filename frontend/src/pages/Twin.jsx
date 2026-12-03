import React, { useState } from "react";
import { api } from "../api";
import { runTwinFixture } from "../twinFixture";

const call = (method, path, body) =>
  api(path, body === undefined ? { method } : { method, body: JSON.stringify(body) });

function Cell({ c }) {
  const cls = c.pass === true ? "kv pass" : c.pass === false ? "kv fail" : "kv";
  return (
    <div className={cls}>
      <b>{c.label}</b>
      {c.value}
    </div>
  );
}

function Bag({ bag }) {
  return (
    <div className="bag">
      <h3>
        袋·{bag.name}
        <span className="bag-note">{bag.note}</span>
      </h3>
      {bag.sections.map((s, i) => (
        <div className="sect" key={i}>
          <div className="sect-name">{s.name}</div>
          <div className="cells">
            {s.cells.map((c, j) => (
              <Cell key={j} c={c} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function Twin() {
  const [paper, setPaper] = useState(null);
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState("");

  const run = async () => {
    setRunning(true);
    setErr("");
    try {
      setPaper(await runTwinFixture(call));
    } catch (e) {
      setErr(e.message);
    } finally {
      setRunning(false);
    }
  };

  return (
    <section className="sheet">
      <h2>双写</h2>
      <div className="form-line">
        <button onClick={run} disabled={running}>
          {running ? "夹具跑动中" : "开测·双写逻辑9"}
        </button>
        <span className="tag">标签：双写逻辑9</span>
        <span className="tag">口径：并成一次</span>
        <span className="tag">不休眠不刷次数</span>
      </div>
      <p className="dim">
        逻辑号9挂在已坏块上，双写甲、双写乙同拍并发写入，同一拍只能有一个迁写主人。
        两笔回执物理号写成集合再数大小：集合大小只能是1，为2整题按错账。备块耗尽后整题转红属如实记账，重置介质可复测。
      </p>
      {err && <p className="err">{err}</p>}
      {paper && (
        <>
          <div className={`verdict ${paper.verdict === "绿" ? "green" : "red"}`}>
            整题：{paper.verdict}
            {paper.wrongBook && " · 错账（回执集合大小为2）"}
            {paper.stopReason && ` · ${paper.stopReason}`}
            <span className="verdict-time">{paper.startedAt}</span>
          </div>
          {paper.bags.map((b, i) => (
            <Bag key={i} bag={b} />
          ))}
          {paper.joint.length > 0 && (
            <div className="bag">
              <h3>
                双写联调纸面
                <span className="bag-note">格一只记回执物理号集合 · 格二只记双耗13备块差 · 格三核对单写对照</span>
              </h3>
              <div className="cells">
                {paper.joint.map((c, i) => (
                  <Cell key={i} c={c} />
                ))}
              </div>
            </div>
          )}
          {paper.accept.length > 0 && (
            <div className="bag">
              <h3>
                双写验收纸面
                <span className="bag-note">最后一格抄回执物理号集合大小</span>
              </h3>
              <div className="cells">
                {paper.accept.map((c, i) => (
                  <Cell key={i} c={c} />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
