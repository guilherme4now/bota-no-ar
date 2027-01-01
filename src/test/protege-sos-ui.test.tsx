import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { SosSettings } from '@/lib/protege/sos';

const mocks=vi.hoisted(()=>({load:vi.fn(),save:vi.fn(),send:vi.fn(),invalidate:vi.fn()}));
vi.mock('@tanstack/react-start',()=>({useServerFn:(fn:unknown)=>fn}));
vi.mock('@tanstack/react-query',()=>({useQueryClient:()=>({invalidateQueries:mocks.invalidate})}));
vi.mock('@/lib/protege/sos.functions',()=>({loadSos:mocks.load,saveSos:mocks.save,sendSos:mocks.send}));
import SosPanel from '@/legacy/protege/SosPanel';
const id='22222222-2222-4222-8222-222222222222';
const settings:SosSettings={senderName:'Maria Teste',contacts:[{id,name:'Contato Um',phone:'5511999991001',authorizedByUser:true}]};
const response=(automaticAvailable=false)=>({settings,version:2,automaticAvailable,historyAvailable:automaticAvailable,history:[]});
const geo=vi.fn();
beforeEach(()=>{
  mocks.load.mockReset();mocks.save.mockReset();mocks.send.mockReset();geo.mockReset();
  Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition:geo}});
});
afterEach(()=>{cleanup();Reflect.deleteProperty(navigator,'geolocation');vi.restoreAllMocks();});

describe('SOS consent and user flow',()=>{
  it('requests GPS only after a click and exposes manual send only after selection and confirmation',async()=>{
    mocks.load.mockResolvedValue(response());
    geo.mockImplementation((success)=>success({coords:{latitude:-23.5,longitude:-46.6,accuracy:20},timestamp:Date.now()}));
    render(<SosPanel userId="test-user"/>);
    await screen.findByText(/Contato Um · final/);
    expect(geo).not.toHaveBeenCalled();
    expect(screen.queryByRole('link',{name:/Abrir WhatsApp/})).toBeNull();
    fireEvent.click(screen.getByRole('checkbox',{name:/Contato Um/}));
    fireEvent.click(screen.getByRole('button',{name:'Compartilhar minha localização'}));
    expect(geo).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('link',{name:/Abrir WhatsApp/})).toBeNull();
    fireEvent.click(screen.getByRole('checkbox',{name:/Confirmo o alerta/}));
    expect(screen.getByRole('link',{name:/Abrir WhatsApp de Contato Um/})).toHaveAttribute('href',expect.stringContaining('maps'));
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it('supports a text-only alert after GPS refusal',async()=>{
    mocks.load.mockResolvedValue(response());
    geo.mockImplementation((_success,error)=>error({code:1}));
    render(<SosPanel userId="test-user"/>);
    await screen.findByText(/Contato Um · final/);
    fireEvent.click(screen.getByRole('checkbox',{name:/Contato Um/}));
    fireEvent.click(screen.getByRole('button',{name:'Compartilhar minha localização'}));
    expect(screen.getByText(/Não foi possível obter sua posição/)).toBeVisible();
    fireEvent.click(screen.getByRole('checkbox',{name:/Confirmo o alerta/}));
    expect(screen.getByRole('link',{name:/Abrir WhatsApp/}).getAttribute('href')).not.toContain('maps');
  });
  it('requires the saved contact list and consent, then makes one automatic request',async()=>{
    mocks.load.mockResolvedValue(response(true));
    mocks.send.mockImplementation(async ({data})=>({
      requestId:data.requestId,createdAt:new Date().toISOString(),hasLocation:false,
      recipients:[{contactId:id,name:'Contato Um',maskedPhone:'•••• 1001',status:'accepted',providerMessageId:'test-accepted'}],
    }));
    render(<SosPanel userId="test-user"/>);
    const send=await screen.findByRole('button',{name:'Enviar alerta SOS'});
    expect(send).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox',{name:/Contato Um/}));
    expect(send).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox',{name:/Confirmo o alerta/}));
    fireEvent.click(send);fireEvent.click(send);
    await waitFor(()=>expect(mocks.send).toHaveBeenCalledOnce());
    expect(mocks.send.mock.calls[0]?.[0].data).toMatchObject({confirmed:true,contacts:[id],location:null});
    expect((await screen.findAllByText(/Aceito pelo provedor; entrega não confirmada/)).length).toBeGreaterThan(0);
  });
  it('registers contacts without any outgoing alert, and only after authorization',async()=>{
    mocks.load.mockResolvedValue({...response(),settings:{senderName:'',contacts:[]}});
    mocks.save.mockResolvedValue({version:3});
    render(<SosPanel userId="test-user"/>);
    fireEvent.change(await screen.findByRole('textbox',{name:'Seu nome para o alerta'}),{target:{value:'Maria Teste'}});
    fireEvent.change(screen.getByRole('textbox',{name:'Nome do contato'}),{target:{value:'Contato Um'}});
    fireEvent.change(screen.getByRole('textbox',{name:'WhatsApp com DDD'}),{target:{value:'(11) 99999-1001'}});
    expect(screen.getByRole('button',{name:'Adicionar contato'})).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox',{name:/A pessoa autorizou/}));
    fireEvent.click(screen.getByRole('button',{name:'Adicionar contato'}));
    fireEvent.click(screen.getByRole('button',{name:'Salvar contatos'}));
    await waitFor(()=>expect(mocks.save).toHaveBeenCalledOnce());
    expect(mocks.save.mock.calls[0]?.[0].data.settings.contacts[0]).toMatchObject({phone:'5511999991001',authorizedByUser:true});
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
