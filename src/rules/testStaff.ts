import type { Employee } from './types';

/**
 * A test helper: the growth fields of an employee added by hand, hired at `salary` with no stars to earn, so tests of
 * other rules are never moved by someone earning a star.
 */
export function noGrowth(salary: number): Pick<Employee, 'potential' | 'stars' | 'workedDays' | 'starDay' |
  'hiredSalary' | 'raiseStars'> {
  return { potential: 0, stars: 0, workedDays: 0, starDay: null, hiredSalary: salary, raiseStars: 0 };
}
