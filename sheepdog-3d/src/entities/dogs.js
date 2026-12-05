// 读犬的唯一入口。context.dogs 非空就用它，否则退回单犬 context.dog；缺犬的测试上下文返回空数组。
export function getDogs(context) {
  const dogs = context.dogs?.length ? context.dogs : [context.dog];
  return dogs.filter(dog => dog && !dog.inactive);
}
