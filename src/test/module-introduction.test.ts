import { describe,it,expect } from 'vitest';
import { canOpenIntroductionConnection } from '../lib/module-introduction';
describe('Assistant preview before connection',()=>{
 it('blocks the connection until the preview was viewed',()=>{expect(canOpenIntroductionConnection(2,false)).toBe(false);expect(canOpenIntroductionConnection(2,true)).toBe(true);});
 it('does not open connection in welcome or preview steps',()=>{expect(canOpenIntroductionConnection(0,true)).toBe(false);expect(canOpenIntroductionConnection(1,true)).toBe(false);});
});