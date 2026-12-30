/** The classes of a course's outline, and the things in them. */
import type { Course, CourseClass, Item } from './schema'

export const classesOf = (course: Course): CourseClass[] =>
  course.units.flatMap(unit => unit.classes)

export const itemsOf = (course: Course): Item[] => classesOf(course).flatMap(one => one.items)
