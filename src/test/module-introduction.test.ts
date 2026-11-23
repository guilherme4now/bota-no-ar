import { describe,it,expect } from 'vitest';
import { canOpenIntroductionConnection, shouldAutoOpenIntroduction } from '../lib/module-introduction';
describe('Assistant preview before connection',()=>{
 it('blocks the connection until the preview was viewed',()=>{expect(canOpenIntroductionConnection(2,false)).toBe(false);expect(canOpenIntroductionConnection(2,true)).toBe(true);});
 it('does not open connection in welcome or preview steps',()=>{expect(canOpenIntroductionConnection(0,true)).toBe(false);expect(canOpenIntroductionConnection(1,true)).toBe(false);});
 it('preserves the first visit introduction without blocking an explicit destination',()=>{expect(shouldAutoOpenIntroduction(true,false,true,false)).toBe(true);expect(shouldAutoOpenIntroduction(false,false,true,false)).toBe(false);});
 it('does not reopen an already completed or dismissed introduction',()=>{expect(shouldAutoOpenIntroduction(true,false,true,true)).toBe(false);expect(shouldAutoOpenIntroduction(true,true,true,false)).toBe(false);});
});