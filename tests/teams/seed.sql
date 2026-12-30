-- 팀을 나누기 전의 자료 (모두 지어낸 것). HMK = 본점팀 표식, TMK = 새 팀 표식, DRAFT = 공개 전 달
insert into stores(name, code, sort, color, hidden) values ('시험점', 'lab', 40, '#1f7a80', true), ('시험점둘', 'labb', 50, '#4d6b3c', true);
insert into staff(name, pin, is_admin) values ('총괄','333333',true), ('HMK관리','333333',false), ('TMK관리','333333',false), ('HMK직원','333333',false), ('TMK직원','333333',false), ('두팀','333333',false), ('기다림','333333',false);
insert into shifts(work_date, workplace, start_time, end_time, staff_id, memo) values
  ('2026-12-01','데빌','','',4,'HMK지난'), ('2027-01-13','데빌','','',4,'HMK메모'), ('2027-01-13','시험점','','',5,'TMK메모'), ('2027-02-13','데빌','','',4,'HMKDRAFT'), ('2027-02-13','시험점','','',5,'TMKDRAFT'),
  ('2027-01-20','데빌','','',6,null), ('2027-01-20','시험점','','',6,null);
insert into submission_answers(staff_id, ym, qkey, choice) values (4,'2027-02','d:2027-02-01','데빌'), (6,'2027-02','d:2027-02-03','시험점');
insert into schedule_status(ym, published, submit_open) values ('2027-01',true,false), ('2027-02',false,true);
