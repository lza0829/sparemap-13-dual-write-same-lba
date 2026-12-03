// 双写逻辑9 · 纸面夹具
//
// 场景：逻辑号9的映射挂在已坏（或必须迁）的块上，双写甲、双写乙两路同拍并发写入，
// 两笔字节不同，以便读出辨主。同一逻辑号同一拍并发写入只能有一个迁写主人。
//
// 口径（一次只听一种，本条听「并成一次」）：
//   两笔请求合并成一次迁写结果——映射与备块只体现一次占用，
//   两笔回执必须指向同一物理号，不得各写各的；映射只增加有限代次。
// 半截（双写半13）口径：一笔失败回退——在途错位拒第二笔半截，
//   不得留下两个对齐成功，不得留下双成功投影。
//
// 判账：两笔回执物理号写成集合再数大小，集合大小为2整题按错账；
//   双耗13备块前后差只能是1；迁迹迁写次数只能为1；核读只看到一次迁写投影。
// 无法双发则对拍记红停测；不休眠、不刷次数。

export const TWIN_LBA = 9; // 本条标签：双写逻辑9
const BYPASS_LBA = 2; // 逻辑号2旁路写入不受影响
const CTRL_LBA = 10; // 单写对照
const SUB_LBA = 5; // 副卡同号并发（副卡没有逻9，同号取「两路同打一个号」之义）
const JIA = "双写甲";
const YI = "双写乙";
const HALF_JIA = "半截甲";
const HALF_YI = "半截乙";

const now = () => (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now());

const cell = (label, value, pass = null) => ({ label, value: String(value), pass });
const sect = (name, cells) => ({ name, cells });
const TODO = (name) => sect(name, [cell("未测", "夹具停测，本格未测")]);

export async function runTwinFixture(call) {
  const get = (path) => call("GET", path);
  const post = (path, body) => call("POST", path, body);

  const mapRow = async (lba) => (await get("/映射")).find((r) => r.lba === lba);
  const spareCount = async () => (await get("/备块")).filter((b) => b.kind === "备用").length;
  const maxId = (rows) => rows.reduce((m, r) => Math.max(m, r.id), 0);
  const trailSince = async (since, lba, kind) =>
    (await get("/迁迹")).filter((r) => r.id > since && r.lba === lba && r.kind === kind).length;
  const projSince = async (since, ref, kind) =>
    (await get("/核读")).filter((r) => r.id > since && r.ref_id === ref && r.kind === kind).length;

  // 准备已坏映射：把逻辑号当前落点标坏；已是坏块则直接坐下
  const ensureBad = async (lba) => {
    const face = await get("/盘面");
    const hit = face.find((c) => c.lba === lba);
    if (!hit) throw new Error(`逻${lba}没有映射落点`);
    if (hit.kind !== "已坏") await post("/坏块/标记", { phys_no: hit.phys_no });
    return hit.phys_no;
  };

  // 真双发：两路同时出手，各记出手的回表时刻；全程不休眠、不补次数
  const fire = async (path, body) => {
    const t0 = now();
    try {
      const data = await post(path, body);
      return { ok: true, data, t0, t1: now() };
    } catch (e) {
      return { ok: false, status: e.status, err: e.message, t0, t1: now() };
    }
  };
  const overlapped = (a, b) => a.t0 <= b.t1 && b.t0 <= a.t1;
  const receiptText = (r) =>
    r.ok ? `物${r.data.phys_no}·第${r.data.generation}代·${r.data.align}` : `失败${r.status ?? ""}·${r.err}`;
  const setText = (set) => `{${set.join(",")}}`;

  const paper = {
    startedAt: new Date().toISOString(),
    semantics: "并成一次",
    bags: [],
    joint: [],
    accept: [],
    verdict: "绿",
    wrongBook: false,
    stopReason: "",
  };

  const bagOk = (bag) => bag.sections.flatMap((s) => s.cells).every((c) => c.pass !== false);

  try {
    // —— 介质：主存卡在手才开测 ——
    const media = await get("/介质");
    const zhu = media.find((m) => m.name === "主存卡") || media[0];
    const fu = media.find((m) => m.name === "副卡");
    const cur = await get("/介质/当前");
    if (cur.id !== zhu.id) await post("/介质/切换", { media_id: zhu.id });

    // ============ 袋一：双写逻辑9（双耗13同袋） ============
    const bag1 = { name: "双写逻辑9", note: "双耗13同袋 · 口径：并成一次 · 同一拍只能一个迁写主人", sections: [] };
    paper.bags.push(bag1);
    const B1 = ["准备已坏", "双发", "回执对拍", "映射", "备块", "迁迹", "核读", "第三笔", "单写对照", "旁路逻2"];
    const fillTodo = (bag, names, from) => names.slice(from).forEach((n) => bag.sections.push(TODO(n)));

    const m0 = await mapRow(TWIN_LBA);
    const l20 = await mapRow(BYPASS_LBA);
    const s0 = await spareCount();
    const t0 = maxId(await get("/迁迹"));
    const p0 = maxId(await get("/核读"));

    // ① 准备已坏
    const badPhys = await ensureBad(TWIN_LBA);
    bag1.sections.push(sect("准备已坏", [
      cell("逻9原映射", `逻9→物${m0.phys_no}·第${m0.generation}代·${m0.align}`),
      cell("已坏落点", `物${badPhys} 已坏`),
    ]));

    // ② 双发（旁路逻2同拍一起打出）
    const [rJia, rYi, rBypass] = await Promise.all([
      fire("/读写/写入", { lba: TWIN_LBA, payload: JIA }),
      fire("/读写/写入", { lba: TWIN_LBA, payload: YI }),
      fire("/读写/写入", { lba: BYPASS_LBA, payload: "旁路2" }),
    ]);
    const twinFired = overlapped(rJia, rYi);
    bag1.sections.push(sect("双发", [
      cell("双写甲字节", JIA),
      cell("双写乙字节", YI),
      cell("双发拍", twinFired ? "同拍双发" : "未能双发", twinFired),
    ]));
    if (!twinFired) {
      // 无法双发：对拍先红，记红停测，绝不改成休眠刷次数
      paper.stopReason = "无法双发，对拍记红停测";
      fillTodo(bag1, B1, 3);
      paper.bags.push({ name: "双写半13", note: "半截双写", sections: [TODO("半截双发")] });
      paper.bags.push({ name: "副卡同号并发", note: "另袋", sections: [TODO("副卡双发")] });
      throw { halt: true };
    }

    // ③ 回执对拍：两笔回执物理号写成集合再数大小
    const okPair = [rJia, rYi].filter((r) => r.ok);
    const physSet = [...new Set(okPair.map((r) => r.data.phys_no))];
    const bothOk = rJia.ok && rYi.ok;
    const setSizeOne = physSet.length === 1;
    if (physSet.length === 2) paper.wrongBook = true; // 集合大小为2，整题按错账
    bag1.sections.push(sect("回执对拍", [
      cell("甲回执", receiptText(rJia), rJia.ok),
      cell("乙回执", receiptText(rYi), rYi.ok),
      cell("回执物理号集合", setText(physSet), bothOk && setSizeOne),
      cell("集合大小", physSet.length, setSizeOne),
    ]));

    // ④ 映射终态：只增加有限代次（恰好一代）
    const m1 = await mapRow(TWIN_LBA);
    const physOk = setSizeOne && m1.phys_no === physSet[0];
    const genOk = m1.generation === m0.generation + 1;
    bag1.sections.push(sect("映射", [
      cell("映射终态", `逻9→物${m1.phys_no}·第${m1.generation}代·${m1.align}`, physOk && m1.align === "对齐"),
      cell("代次口径", `第${m0.generation}代→第${m1.generation}代（只进一代）`, genOk),
    ]));

    // ⑤ 备块：双耗13备块前后差只能是1
    const s1 = await spareCount();
    const cost = s0 - s1;
    bag1.sections.push(sect("备块", [
      cell("双耗13备块前后差", `备用${s0}→${s1}·耗${cost}`, cost === 1),
    ]));

    // ⑥ 迁迹：迁写次数只能为1口径
    const migCount = await trailSince(t0, TWIN_LBA, "迁写");
    bag1.sections.push(sect("迁迹", [
      cell("迁写次数", `${migCount}次（只能为1）`, migCount === 1),
    ]));

    // ⑦ 核读：只看到一次迁写投影；读出辨主
    const projCount = await projSince(p0, TWIN_LBA, "映射");
    const readback = await post("/读写/读回", { lba: TWIN_LBA });
    const ownerOk =
      [JIA, YI].includes(readback.payload) && readback.phys_no === m1.phys_no && readback.verify === "通过";
    bag1.sections.push(sect("核读", [
      cell("迁写投影", `${projCount}次（只看到一次）`, projCount === 1),
      cell("核读辨主", `物${readback.phys_no}·${readback.payload || "空"}·${readback.verify}`, ownerOk),
    ]));

    // ⑧ 第三笔：双写结束后再来，只走收口后映射
    const rThird = await fire("/读写/写入", { lba: TWIN_LBA, payload: "第三笔" });
    const m2 = await mapRow(TWIN_LBA);
    const s2 = await spareCount();
    const thirdOk =
      rThird.ok && rThird.data.phys_no === m1.phys_no && m2.phys_no === m1.phys_no &&
      m2.generation === m1.generation && s2 === s1;
    bag1.sections.push(sect("第三笔", [
      cell("第三笔回执", receiptText(rThird), thirdOk),
      cell("收口后映射", `逻9→物${m2.phys_no}·第${m2.generation}代·备用${s2}（不另占备块）`, thirdOk),
    ]));

    // ⑨ 单写对照：一笔一备块
    const c0 = await mapRow(CTRL_LBA);
    const cs0 = await spareCount();
    const ct0 = maxId(await get("/迁迹"));
    const cBad = await ensureBad(CTRL_LBA);
    const rCtrl = await fire("/读写/写入", { lba: CTRL_LBA, payload: "单写对照" });
    const c1 = await mapRow(CTRL_LBA);
    const cs1 = await spareCount();
    const cTrail = await trailSince(ct0, CTRL_LBA, "迁写");
    const ctrlCost = cs0 - cs1;
    const ctrlOk =
      rCtrl.ok && ctrlCost === 1 && c1.phys_no === rCtrl.data.phys_no &&
      c1.generation === c0.generation + 1 && cTrail === 1;
    bag1.sections.push(sect("单写对照", [
      cell("对照准备", `逻${CTRL_LBA}→物${cBad} 已坏`),
      cell("单写对照备块差", `备用${cs0}→${cs1}·耗${ctrlCost}`, ctrlCost === 1),
      cell("单写对照回执", receiptText(rCtrl), ctrlOk),
    ]));

    // ⑩ 旁路逻2：与双发同拍打出，不受影响
    const l21 = await mapRow(BYPASS_LBA);
    const bypassOk =
      rBypass.ok && rBypass.data.phys_no === l20.phys_no &&
      l21.phys_no === l20.phys_no && l21.generation === l20.generation;
    bag1.sections.push(sect("旁路逻2", [
      cell("旁路回执", receiptText(rBypass), bypassOk),
      cell("逻2映射", `逻2→物${l21.phys_no}·第${l21.generation}代（未动）`, bypassOk),
    ]));

    // ============ 袋二：双写半13（半截双写，一笔失败回退） ============
    const bag2 = { name: "双写半13", note: "半截双写 · 口径：一笔失败回退", sections: [] };
    paper.bags.push(bag2);
    const hs0 = await spareCount();
    const ht0 = maxId(await get("/迁迹"));
    const hp0 = maxId(await get("/核读"));
    const hBad = await ensureBad(TWIN_LBA);
    const [hJia, hYi] = await Promise.all([
      fire("/读写/半截", { lba: TWIN_LBA, payload: HALF_JIA }),
      fire("/读写/半截", { lba: TWIN_LBA, payload: HALF_YI }),
    ]);
    const halfFired = overlapped(hJia, hYi);
    if (!halfFired) {
      bag2.sections.push(sect("半截双发", [cell("双发拍", "未能双发", false)]));
      paper.stopReason = "半截无法双发，对拍记红停测";
      paper.bags.push({ name: "副卡同号并发", note: "另袋", sections: [TODO("副卡双发")] });
      throw { halt: true };
    }
    const hOk = [hJia, hYi].filter((r) => r.ok);
    const hFail = [hJia, hYi].filter((r) => !r.ok);
    const hm1 = await mapRow(TWIN_LBA);
    const hs1 = await spareCount();
    const hTrail = await trailSince(ht0, TWIN_LBA, "半截");
    const hProj = await projSince(hp0, TWIN_LBA, "半截");
    const alignedWins = hOk.filter((r) => r.data.align === "对齐").length;
    const oneBack = hOk.length === 1 && hFail.length === 1 && hFail[0].status === 409; // 一笔失败回退
    bag2.sections.push(sect("准备已坏", [cell("已坏落点", `物${hBad} 已坏`)]));
    bag2.sections.push(sect("半截双发", [
      cell("半截甲字节", HALF_JIA),
      cell("半截乙字节", HALF_YI),
      cell("双发拍", "同拍双发", true),
    ]));
    bag2.sections.push(sect("回执对拍", [
      cell("甲回执", receiptText(hJia)),
      cell("乙回执", receiptText(hYi)),
      cell("一成一退", oneBack ? "一笔失败回退" : "未现一笔失败回退", oneBack),
    ]));
    bag2.sections.push(sect("投影与备块", [
      cell("对齐成功数", `${alignedWins}（不得留下两个对齐成功）`, alignedWins < 2),
      cell("半截投影", `${hProj}次（不得留下双成功投影）`, hProj === 1),
      cell("半截迁迹", `${hTrail}次`, hTrail === 1),
      cell("备块前后差", `备用${hs0}→${hs1}·耗${hs0 - hs1}`, hs0 - hs1 === 1),
      cell("在途终态", `逻9→物${hm1.phys_no}·${hm1.align}`, hm1.align === "错位"),
    ]));

    // ============ 袋三：副卡同号并发（另袋，不串主卡） ============
    const bag3 = { name: "副卡同号并发", note: "另袋 · 副卡同号并发不串主卡", sections: [] };
    paper.bags.push(bag3);
    const mainMap = await mapRow(TWIN_LBA);
    const mainSpare = await spareCount();
    if (!fu) {
      bag3.sections.push(sect("副卡双发", [cell("副卡", "没有副卡", false)]));
    } else {
      await post("/介质/切换", { media_id: fu.id });
      try {
        const fs0 = await spareCount();
        const ft0 = maxId(await get("/迁迹"));
        const fBad = await ensureBad(SUB_LBA);
        const [fJia, fYi] = await Promise.all([
          fire("/读写/写入", { lba: SUB_LBA, payload: "副卡甲" }),
          fire("/读写/写入", { lba: SUB_LBA, payload: "副卡乙" }),
        ]);
        const subFired = overlapped(fJia, fYi);
        if (!subFired) {
          bag3.sections.push(sect("副卡双发", [cell("双发拍", "未能双发", false)]));
          paper.stopReason = "副卡无法双发，对拍记红停测";
          throw { halt: true };
        }
        const fOk = [fJia, fYi].filter((r) => r.ok);
        const fSet = [...new Set(fOk.map((r) => r.data.phys_no))];
        const fm1 = await mapRow(SUB_LBA);
        const fs1 = await spareCount();
        const fTrail = await trailSince(ft0, SUB_LBA, "迁写");
        const subOk = fOk.length === 2 && fSet.length === 1 && fs0 - fs1 === 1 && fTrail === 1 &&
          fm1.phys_no === fSet[0];
        bag3.sections.push(sect("副卡双发", [
          cell("副卡回执集合", setText(fSet), fSet.length === 1),
          cell("副卡备块前后差", `备用${fs0}→${fs1}·耗${fs0 - fs1}`, fs0 - fs1 === 1),
          cell("副卡迁写次数", `${fTrail}次`, fTrail === 1),
          cell("副卡终态", `逻${SUB_LBA}→物${fm1.phys_no}·第${fm1.generation}代（物${fBad}已坏迁出）`, subOk),
        ]));
      } finally {
        await post("/介质/切换", { media_id: zhu.id });
      }
      // 不串主卡：主卡逻9终态与备块数原样
      const mainMap1 = await mapRow(TWIN_LBA);
      const mainSpare1 = await spareCount();
      const noTangle =
        mainMap1.phys_no === mainMap.phys_no && mainMap1.generation === mainMap.generation &&
        mainMap1.align === mainMap.align && mainSpare1 === mainSpare;
      bag3.sections.push(sect("不串主卡", [
        cell("主卡逻9终态", `逻9→物${mainMap1.phys_no}·第${mainMap1.generation}代·${mainMap1.align}（原样）`, noTangle),
        cell("主卡备块", `备用${mainSpare}→${mainSpare1}（未动）`, noTangle),
      ]));
    }

    // ============ 双写联调纸面 / 双写验收纸面 ============
    paper.joint = [
      cell("回执物理号集合", setText(physSet), setSizeOne), // 联调再增一格，只记回执物理号集合
      cell("双耗13备块差", `耗${cost}`, cost === 1), // 第二格只记双耗13备块差
      cell("单写对照一个备块", `耗${ctrlCost}`, ctrlCost === 1), // 第三格核对单写对照只占一个备块
    ];
    const b1ok = bagOk(bag1);
    const b2ok = bagOk(bag2);
    const b3ok = bagOk(bag3);
    paper.accept = [
      cell("双写逻辑9", b1ok ? "绿" : "红", b1ok),
      cell("双耗13", `耗${cost}`, cost === 1),
      cell("双写半13", b2ok ? "一笔失败回退" : "红", b2ok),
      cell("副卡不串主卡", b3ok ? "未串" : "红", b3ok),
      cell("回执物理号集合大小", physSet.length, setSizeOne), // 验收纸面最后一格抄集合大小
    ];
    if (!b1ok || !b2ok || !b3ok) paper.verdict = "红";
  } catch (e) {
    if (!e || !e.halt) {
      paper.stopReason = `夹具中断：${e && e.message ? e.message : e}`;
    }
    paper.verdict = "红";
  }
  if (paper.wrongBook) paper.verdict = "红"; // 回执集合大小为2，整题按错账
  return paper;
}
