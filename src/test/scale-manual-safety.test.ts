import { beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), getUser: vi.fn() }));
vi.mock("../server/edge/_shim", () => ({
  Deno: { env: { get: () => "test" } },
  createClient: () => ({ from: mock.from, rpc: mock.rpc, auth: { getUser: mock.getUser } }),
}));
import { handler } from "../server/edge/atentai-api/index";
import { ruleInputSchema } from "../lib/scale/rule-input";
import { manualShiftIssue } from "../lib/scale/manual-validation";

const payload = {
  company_id: "company",
  unit_id: "unit",
  employee_id: "employee",
  starts_at: "2026-12-21T11:00:00Z",
  ends_at: "2026-12-21T20:00:00Z",
  break_minutes: 60,
};
const rule = {
  company_id: "company",
  unit_id: "unit",
  daily_max_minutes: 480,
  weekly_max_minutes: 2400,
  min_rest_minutes: 660,
  min_intrajourney_break_minutes: 60,
  weekly_rest_minutes: 1440,
  rest_day: "sabado_domingo",
  min_coverage: 0,
  source: "contrato",
  effective_from: "2026-12-21",
  effective_to: null,
};
const post = (path: string, body: object) =>
  handler(
    new Request("https://test.invalid/atentai-api" + path, {
      method: "POST",
      headers: { Authorization: "Bearer test" },
      body: JSON.stringify(body),
    }),
  );
beforeEach(() => {
  vi.resetAllMocks();
  mock.getUser.mockResolvedValue({ data: { user: { id: "manager" } }, error: null });
  mock.rpc.mockResolvedValue({ data: true, error: null });
});
describe("Proteções da API de escala", () => {
  it.each(["/scale/publications", "/scale/versions/publish", "/scale/versions/cancel"])(
    "bloqueia caminho legado sem gravar: %s",
    async (path) => {
      expect((await post(path, {})).status).toBe(409);
      expect(mock.from).not.toHaveBeenCalled();
      expect(mock.rpc).not.toHaveBeenCalled();
    },
  );
  it("recusa pausa inválida antes de qualquer escrita", async () => {
    expect((await post("/scale/shifts", { ...payload, break_minutes: 540 })).status).toBe(400);
    expect(mock.from).not.toHaveBeenCalled();
  });
  it("recusa novo turno que começa dia 15 no fuso da unidade mesmo após meia-noite UTC", async () => {
    const employee={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),maybeSingle:vi.fn().mockResolvedValue({data:{id:"employee"},error:null})};
    const unit={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),maybeSingle:vi.fn().mockResolvedValue({data:{timezone:"America/Sao_Paulo"},error:null})};
    mock.from.mockImplementation(table=>table==="company_units"?unit:employee);
    const res=await post("/scale/shifts",{...payload,starts_at:"2026-12-16T02:00:00Z",ends_at:"2026-12-16T11:00:00Z"});
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("16/12/2026");
    expect(mock.from).not.toHaveBeenCalledWith("scale_shifts");
  });
  it("recusa funcionário inativo ou de outra unidade", async () => {
    const chain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    };
    mock.from.mockReturnValue(chain);
    expect((await post("/scale/shifts", payload)).status).toBe(400);
    expect(chain.eq).toHaveBeenCalledWith("active", true);
    expect(chain.eq).toHaveBeenCalledWith("unit_id", "unit");
  });
  it("recusa usuário sem permissão antes de consultar dados", async () => {
    mock.rpc.mockResolvedValue({ data: false });
    expect((await post("/scale/shifts", payload)).status).toBe(403);
    expect(mock.from).not.toHaveBeenCalled();
  });
  it("aceita o identificador sábado/domingo, fim nulo e cobertura zero na validação", () => {
    expect(ruleInputSchema.parse(rule).min_coverage).toBe(0);
    expect(ruleInputSchema.safeParse({ ...rule, effective_to: "2026-12-20" }).success).toBe(false);
    expect(ruleInputSchema.safeParse({ ...rule, daily_max_minutes: -1 }).success).toBe(false);
  });
  it("preserva regra atual quando falta a transação de versão", async () => {
    const chain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: { id: "current" }, error: null }),
      update: vi.fn(),
      insert: vi.fn(),
    };
    mock.from.mockReturnValue(chain);
    expect((await post("/scale/rules", rule)).status).toBe(409);
    expect(chain.update).not.toHaveBeenCalled();
    expect(chain.insert).not.toHaveBeenCalled();
  });
  it("valida turno que cruza meia-noite sem confundir duração e pausa", () => {
    expect(manualShiftIssue("2026-12-21T23:00:00Z", "2026-12-22T07:00:00Z", 60)).toBeNull();
    expect(manualShiftIssue(payload.ends_at, payload.starts_at, 60)).not.toBeNull();
  });
});

describe("Auditoria de conflitos e pedidos", () => {
  const get = (path:string) => handler(new Request("https://test.invalid/atentai-api"+path,{headers:{Authorization:"Bearer test"}}));
  const rules={daily_max_minutes:480,min_rest_minutes:660,min_intrajourney_break_minutes:60};
  it("não acusa jornada líquida de 8h nem turno cancelado", async()=>{
    const rows=[{id:"a",employee_id:"e",starts_at:"2026-12-21T11:00:00Z",ends_at:"2026-12-21T20:00:00Z",break_minutes:60,status:"published"},
      {id:"b",employee_id:"e",starts_at:"2026-12-21T11:00:00Z",ends_at:"2026-12-21T20:00:00Z",break_minutes:0,status:"cancelled"}];
    const chain={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),neq:vi.fn().mockReturnThis(),order:vi.fn().mockResolvedValue({data:rows,error:null}),maybeSingle:vi.fn().mockResolvedValue({data:rules,error:null})};
    mock.from.mockReturnValue(chain);
    const res=await get("/scale/conflicts?unit_id=unit");
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual([]);
  });
  it("não devolve ausência de conflitos quando a leitura falha",async()=>{
    const chain={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),neq:vi.fn().mockReturnThis(),order:vi.fn().mockResolvedValue({data:null,error:{message:"offline"}}),maybeSingle:vi.fn().mockResolvedValue({data:rules,error:null})};
    mock.from.mockReturnValue(chain);
    expect((await get("/scale/conflicts?unit_id=unit")).status).toBe(503);
  });
  it("não confunde erro ao consultar a regra com histórico vazio", async()=>{
    const chain={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),maybeSingle:vi.fn().mockResolvedValue({data:null,error:{message:"offline"}})};
    mock.from.mockReturnValue(chain);
    expect((await get("/scale/rule-versions?unit_id=unit")).status).toBe(503);
  });
  it.each([
    [null,null],
    ["2026-12-22T03:00:00Z","2026-12-21T03:00:00Z"],
    ["2026-12-21T00:00","2026-12-22T00:00"],
  ])("recusa ausência sem período válido e fuso explícito (%s / %s)",async(start,end)=>{
    const res=await post("/scale/requests",{company_id:"company",unit_id:"unit",requester_employee_id:"employee",request_type:"time_off",requested_starts_at:start,requested_ends_at:end});
    expect(res.status).toBe(400);
    expect(mock.from).not.toHaveBeenCalled();
  });
});
