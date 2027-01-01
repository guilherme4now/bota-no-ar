import {render,screen,fireEvent} from '@testing-library/react';
import {describe,it,expect,vi} from 'vitest';
import BolsoBalanceSummary from '@/legacy/BolsoBalanceSummary';

describe('Resumo no início do Bolso',()=>{
 it('não apresenta valores fictícios como saldo real',()=>{
   const add=vi.fn();
   render(<BolsoBalanceSummary summary={{is_demo:true,balance_cents:333000,income_cents:845000,expense_cents:512000}} onAdd={add} onDetails={()=>{}}/>);
   expect(screen.queryByText(/3.330/)).not.toBeInTheDocument();
   fireEvent.click(screen.getByRole('button',{name:'Novo lançamento'}));expect(add).toHaveBeenCalledOnce();
 });
 it('exibe os valores registrados e abre o resumo',()=>{
   const open=vi.fn();render(<BolsoBalanceSummary summary={{is_demo:false,balance_cents:12500,income_cents:25000,expense_cents:12500}} onAdd={()=>{}} onDetails={open}/>);
   expect(screen.getAllByText(/125,00/)).toHaveLength(2);
   fireEvent.click(screen.getByRole('button',{name:'Ver resumo'}));expect(open).toHaveBeenCalledOnce();
 });
 it('não assume saldo zero para resumo incompleto',()=>{
   render(<BolsoBalanceSummary summary={{income_cents:0}} onAdd={()=>{}} onDetails={()=>{}}/>);
   expect(screen.getByRole('status')).toHaveTextContent('indisponível');
 });
});
